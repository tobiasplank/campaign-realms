/**
 * Codex tools (plan 20261215_plan_claude_mcp_server.md, M2): DM roles list,
 * read, write and extend codex articles (lore, history, persons, places with
 * a longer text). Texts come as Markdown and go through `markdownToDoc` and
 * the codex's own parser and `saveWikiEntry`. An article may be linked to a
 * world register node, the way the codex page links them.
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, InputError, only, optionalId, text } from '../input';
import { nextAiStage, type AiStage } from '../../../src/lib/campaignContent/aiMark';
import type { PlainObject } from '../../../src/lib/validate';
import { cleanWikiPayload, newWikiPayload, WIKI_LIMITS, WIKI_TYPES, type WikiType } from '../../../src/lib/wiki/entry';
import { parseWikiDoc, WIKI_DOC_LIMITS, type WikiDoc } from '../../../src/lib/wiki/doc';
import { fetchWikiRecipients, loadWiki, saveWikiEntry, type OpenWikiItem } from '../../../src/lib/wiki/store';
import { contentVisibility, loadWorldNodes, type WorldNode } from '../../../src/lib/world';
import { refuseHiddenLinks, saveNode } from './world';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { appendMarkdown, docToMarkdown, markdownToDoc } from '../../../src/lib/textImport/markdown';
import { explain, requireDm, requireModule, type ToolContext } from './context';
import type { OpenCampaign } from '../session';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const reach = (item: OpenWikiItem): string => (item.visibility === 'gm' ? 'DM only' : item.visibility === 'party' ? 'everyone' : 'selected');

export const describeArticles = (items: readonly OpenWikiItem[]): string =>
  items.map((item) => `- ${item.id} [${item.payload.type}, ${reach(item)}] "${item.payload.title}"${item.payload.summary ? `: ${item.payload.summary}` : ''}`).join('\n');

async function openCodex(session: ToolContext['session'], publicId: string): Promise<OpenCampaign> {
  const open = await session.open(publicId);
  requireDm(open);
  requireModule(open, 'codex');
  return open;
}

export const CODEX_ARG_KEYS = ['title', 'type', 'summary', 'text', 'visibility', 'worldId', 'ai'] as const;

export const CODEX_PROPERTIES = {
  title: { type: 'string', maxLength: WIKI_LIMITS.title },
  type: { type: 'string', enum: [...WIKI_TYPES] },
  summary: { type: 'string', maxLength: WIKI_LIMITS.summary, description: 'Short text under the title and in lists.' },
  text: { type: 'string', maxLength: WIKI_DOC_LIMITS.text, description: 'Article text in Markdown.' },
  visibility: { type: 'string', enum: ['gm', 'party'], description: 'Default gm.' },
  worldId: { type: 'string', description: 'World register node this article describes. A party node needs a party article.' },
  ...AI_PROPERTY,
} as const;

export interface CodexArgs {
  title: string;
  type: WikiType;
  summary: string;
  doc: WikiDoc;
  visibility: 'gm' | 'party';
  worldId: string | null;
  /** Undefined: the caller's default stage */
  ai?: AiStage;
}

export function parseCodexArgs(input: PlainObject): CodexArgs {
  const doc = parseWikiDoc(markdownToDoc(text(input, 'text', WIKI_DOC_LIMITS.text)));
  if (!doc) throw new InputError('The text is too long or uses formatting the codex does not support.');
  return {
    title: text(input, 'title', WIKI_LIMITS.title),
    type: choice(input, 'type', WIKI_TYPES),
    summary: text(input, 'summary', WIKI_LIMITS.summary, false),
    doc,
    visibility: choice(input, 'visibility', ['gm', 'party'] as const, 'gm'),
    worldId: optionalId(input, 'worldId'),
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
}

/**
 * Saves a new article (DM roles and module checked) and links it to its
 * world node, which must be in `nodes` and not linked yet. Returns its id.
 */
export async function writeCodexArticle(open: OpenCampaign, nodes: WorldNode[], args: CodexArgs, stage: AiStage = 'generated'): Promise<string> {
  const node = args.worldId ? nodes.find((entry) => entry.id === args.worldId) : undefined;
  if (args.worldId && !node) throw new Error('worldId is not in the world register. Use world_list.');
  if (node?.payload.wikiId) throw new Error(`The world node is already linked to codex article ${node.payload.wikiId}; extend that one with codex_append.`);
  const id = uuidV7();
  const known = node ? await contentVisibility(open.summary.id) : new Map();
  known.set(id, args.visibility);
  // Before the article is written, so none is left without its node
  if (node) refuseHiddenLinks(node.visibility === 'party' ? 'party' : 'gm', { parentId: node.payload.parentId, wikiId: id }, node, (target) => known.get(target));
  const wiki = await loadWiki(open.summary.id, open.keys, open.identity);
  const payload = cleanWikiPayload({ ...newWikiPayload(id, args.title), type: args.type, ...(args.summary ? { summary: args.summary } : {}), doc: args.doc, ai: args.ai ?? stage }, id);
  const recipients = await fetchWikiRecipients(open.summary.id, open.identity);
  await saveWikiEntry({ campaignId: open.summary.id, payload, visibility: args.visibility, previous: null, id, reserved: wiki.fragmentIds }, recipients, open.keys, open.identity);
  if (node) {
    const visibility = node.visibility === 'party' ? 'party' : 'gm';
    await saveNode(open, { title: node.payload.title, type: node.payload.type, parentId: node.payload.parentId, summary: node.payload.summary, wikiId: id, visibility }, node, (target) => known.get(target));
    node.payload = { ...node.payload, wikiId: id };
  }
  return id;
}

export function codexTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'codex_list',
      title: 'List codex articles',
      description: 'Lists the codex articles (DM roles) with id, type, who reads them and summary. Filter with words.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, query: { type: 'string' } }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'query']);
        const publicId = campaignArg(input);
        const words = text(input, 'query', 200, false).toLowerCase().split(/\s+/).filter(Boolean);
        try {
          const open = await openCodex(session, publicId);
          const { items } = await loadWiki(open.summary.id, open.keys, open.identity);
          const found = items.filter((item) => words.every((word) => `${item.payload.title} ${item.payload.summary ?? ''} ${(item.payload.aliases ?? []).join(' ')}`.toLowerCase().includes(word)));
          return {
            text: found.length ? describeArticles(found) : 'No matching articles.',
          };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'codex_read',
      title: 'Read a codex article',
      description: 'Returns the title, summary and text of a codex article (DM roles see its secret passages too).',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string' } }, required: ['campaign', 'id'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'id']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        try {
          const open = await openCodex(session, publicId);
          const item = (await loadWiki(open.summary.id, open.keys, open.identity)).items.find((entry) => entry.id === id);
          if (!item) return fail('No codex article with this id. Use codex_list.');
          const summary = item.payload.summary ? `\n\n${item.payload.summary}` : '';
          return { text: `# ${item.payload.title} [${item.payload.type}, ${reach(item)}]${summary}\n\n${docToMarkdown(item.payload.doc)}` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'codex_write',
      title: 'Write a codex article',
      description: `Creates a codex article (DM roles): background, history, lore, deities, peoples, or the long description of a place, organization or person. Text in Markdown (headings, lists, tables, bold, italic, links). visibility gm: DM roles only; party: every member. worldId links the article to a world register node (create the node first with world_create). Types: ${WIKI_TYPES.join(', ')}.`,
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, ...CODEX_PROPERTIES }, required: ['campaign', 'title', 'type', 'text'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', ...CODEX_ARG_KEYS]);
        const publicId = campaignArg(input);
        const args = parseCodexArgs(input);
        try {
          const open = await openCodex(session, publicId);
          const nodes = args.worldId ? await loadWorldNodes(open.summary.id, open.keys, open.identity) : [];
          const id = await writeCodexArticle(open, nodes, args);
          return { text: `Created codex article ${id} "${args.title}" (${args.visibility})${args.worldId ? `, linked to @[world:${args.worldId}]` : ''}.` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'codex_append',
      title: 'Extend a codex article',
      description: 'Appends Markdown to the end of a codex article (DM roles). Secret passages and everything else in the article stay as they are.',
      inputSchema: {
        type: 'object',
        properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string' }, text: { type: 'string', maxLength: WIKI_DOC_LIMITS.text }, ...AI_PROPERTY },
        required: ['campaign', 'id', 'text'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'id', 'text', 'ai']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        const markdown = text(input, 'text', WIKI_DOC_LIMITS.text);
        const stage = aiArg(input) ?? 'assisted';
        try {
          const open = await openCodex(session, publicId);
          const wiki = await loadWiki(open.summary.id, open.keys, open.identity);
          const item = wiki.items.find((entry) => entry.id === id);
          if (!item) return fail('No codex article with this id. Use codex_list.');
          // DM roles read the article with its secret passages; the secret marks must stay
          const doc = parseWikiDoc(appendMarkdown(item.payload.doc, markdown), { secrets: true });
          if (!doc) return fail('The article would get too long or the formatting is not supported.');
          const recipients = await fetchWikiRecipients(open.summary.id, open.identity);
          const visibility = item.visibility === 'party' || item.visibility === 'selected' ? item.visibility : 'gm';
          await saveWikiEntry({ campaignId: open.summary.id, payload: { ...item.payload, doc, ai: nextAiStage(item.payload, stage) }, visibility, previous: item, id: item.id, reserved: wiki.fragmentIds }, recipients, open.keys, open.identity);
          return { text: `Extended codex article ${item.id}.` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
