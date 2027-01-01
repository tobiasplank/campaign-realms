/**
 * Codex tools (plan 20261215_plan_claude_mcp_server.md, M2): DM roles list,
 * read, write and extend codex articles (lore, history, persons, places with
 * a longer text). Texts come as Markdown and go through `markdownToDoc` and
 * the codex's own parser and `saveWikiEntry`. An article may be linked to a
 * world register node, the way the codex page links them.
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, flag, only, optionalId, text } from '../input';
import { nextAiStage, type AiStage } from '../../../src/lib/campaignContent/aiMark';
import { clip, type PlainObject } from '../../../src/lib/validate';
import { WIKI_LIMITS, WIKI_TYPES, type WikiType } from '../../../src/lib/wiki/entry';
import { parseWikiDoc, WIKI_DOC_LIMITS, type WikiDoc } from '../../../src/lib/wiki/doc';
import { articleRows, fetchWikiRecipients, loadWiki, saveWikiEntry, type OpenWikiItem } from '../../../src/lib/wiki/store';
import { nodeRows, type WorldNode, type WorldNodeInput } from '../../../src/lib/world';
import { isWorldType } from '../../../src/lib/world/articles';
import type { VisibilityOf } from '../../../src/lib/world/links';
import { WORLD_LIMITS } from '../../../src/lib/world/node';
import { canSaveLocked } from '../../../src/lib/world/saving';
import { articleDoc, storeArticle } from './article';
import { dropArticle, findDuplicate, HIDDEN_LINK_TEXT, loadWorldState, saveNode, withoutLostArticle, type WorldState } from './worldPlan';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { appendMarkdown, docToMarkdown } from '../../../src/lib/textImport/markdown';
import { explain, requireDm, requireModule, type ToolContext } from './context';
import { originHint, originTag, requireConfirmed } from '../origin';
import type { OpenCampaign } from '../session';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const reach = (item: OpenWikiItem): string => (item.visibility === 'gm' ? 'DM only' : item.visibility === 'party' ? 'everyone' : 'selected');

export const describeArticles = (items: readonly OpenWikiItem[]): string =>
  items.map((item) => `- ${item.id} [${item.payload.type}, ${reach(item)}] "${item.payload.title}"${item.payload.summary ? `: ${item.payload.summary}` : ''}${originTag(...articleRows(item))}`).join('\n');

async function openCodex(session: ToolContext['session'], publicId: string): Promise<OpenCampaign> {
  const open = await session.open(publicId);
  requireDm(open);
  requireModule(open, 'codex');
  return open;
}

export const CODEX_ARG_KEYS = ['title', 'type', 'summary', 'text', 'visibility', 'worldId', 'allowDuplicate', 'ai'] as const;

export const CODEX_PROPERTIES = {
  title: { type: 'string', maxLength: WIKI_LIMITS.title },
  type: { type: 'string', enum: [...WIKI_TYPES] },
  summary: { type: 'string', maxLength: WIKI_LIMITS.summary, description: 'Short text under the title and in lists.' },
  text: { type: 'string', maxLength: WIKI_DOC_LIMITS.text, description: 'Article text in Markdown.' },
  visibility: { type: 'string', enum: ['gm', 'party'], description: 'Default gm.' },
  worldId: { type: 'string', description: 'World register entry this article describes. A party entry needs a party article.' },
  allowDuplicate: { type: 'boolean', description: 'Without worldId: true only when this place, organization or person is really a different one than the entry of the same name.' },
  ...AI_PROPERTY,
} as const;

export interface CodexArgs {
  title: string;
  type: WikiType;
  summary: string;
  doc: WikiDoc;
  visibility: 'gm' | 'party';
  worldId: string | null;
  allowDuplicate: boolean;
  /** Undefined: the caller's default stage */
  ai?: AiStage;
}

export function parseCodexArgs(input: PlainObject): CodexArgs {
  return {
    title: text(input, 'title', WIKI_LIMITS.title),
    type: choice(input, 'type', WIKI_TYPES),
    summary: text(input, 'summary', WIKI_LIMITS.summary, false),
    doc: articleDoc(text(input, 'text', WIKI_DOC_LIMITS.text)),
    visibility: choice(input, 'visibility', ['gm', 'party'] as const, 'gm'),
    worldId: optionalId(input, 'worldId'),
    allowDuplicate: flag(input, 'allowDuplicate'),
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
}

export interface CodexPlan {
  /** Id of the article */
  id: string;
  /** Its entry in the world register: one that exists, or a new one for a place, organization or person */
  entry: { input: Omit<WorldNodeInput, 'campaignId'>; previous: WorldNode | null } | null;
  /** The entry as it will be, for what comes after it in an import */
  node: WorldNode | null;
  problem: string | null;
}

/** What an article does to the world register; nothing is written while there is a `problem` */
export function planArticle(args: CodexArgs, nodes: readonly WorldNode[], readers: VisibilityOf, stage: AiStage): CodexPlan {
  const plan: CodexPlan = { id: uuidV7(), entry: null, node: null, problem: null };
  const wrong = (problem: string): CodexPlan => ({ ...plan, problem });
  let previous: WorldNode | null = null;
  if (args.worldId) {
    previous = withoutLostArticle(nodes.find((entry) => entry.id === args.worldId) ?? null, readers);
    if (!previous) return wrong('worldId is not in the world register. Use world_list.');
    if (previous.payload.wikiId) return wrong(`The world entry already has the codex article ${previous.payload.wikiId}; extend that one with codex_append.`);
  } else {
    if (!isWorldType(args.type)) return plan;
    const same = args.allowDuplicate ? null : withoutLostArticle(findDuplicate(nodes, args.title, args.type), readers);
    if (same?.payload.wikiId) return wrong(`"${same.payload.title}" already has the codex article ${same.payload.wikiId}; extend that one with codex_append, or pass allowDuplicate when this is really a different one.`);
    if (same) return wrong(`The world register already has "${same.payload.title}" (${same.payload.type}, ${same.visibility}). Pass worldId ${same.id} when the article is about it, or allowDuplicate when this is really a different one.`);
  }
  const visibility = previous ? (previous.visibility === 'party' ? 'party' : 'gm') : args.visibility;
  const { title, type, parentId, summary } = previous?.payload ?? { title: clip(args.title, WORLD_LIMITS.title), type: args.type, parentId: null, summary: clip(args.summary, WORLD_LIMITS.summary) };
  if (!isWorldType(type)) return plan;
  const id = previous?.id ?? uuidV7();
  const input = { ...(previous ? {} : { id, ai: args.ai ?? stage }), title, type, parentId, summary, wikiId: plan.id, visibility };
  if (!canSaveLocked({ campaignId: '', ...input }, previous, (target) => (target === plan.id ? args.visibility : readers(target)), {})) return wrong(HIDDEN_LINK_TEXT);
  return { ...plan, entry: { input, previous }, node: { ...(previous ?? { updatedAt: '' }), id, visibility, payload: { ...previous?.payload, v: 1, title, type, parentId, summary, wikiId: plan.id } } };
}

/**
 * Saves a new article (DM roles and module checked) and its entry, which goes
 * first: it names the article, so an open page of a DM never makes a second
 * one. Tells what was written.
 */
export async function writeCodexArticle(open: OpenCampaign, state: Pick<WorldState, 'nodes' | 'readers'>, args: CodexArgs, stage: AiStage = 'generated'): Promise<{ id: string; worldId: string | null; node: WorldNode | null }> {
  const { id, entry, node, problem } = planArticle(args, state.nodes, state.readers, stage);
  if (problem) throw new Error(problem);
  if (entry?.previous) requireConfirmed(...nodeRows(entry.previous));
  if (entry) await saveNode(open, entry.input, entry.previous, { visibilityOf: (target) => (target === id ? args.visibility : state.readers(target)) });
  try {
    await storeArticle(open, { id, title: args.title, type: args.type, summary: args.summary, doc: args.doc, visibility: args.visibility, ai: args.ai ?? stage });
  } catch (err) {
    if (node) await dropArticle(open, node.id).catch(() => undefined);
    if (!node || entry?.previous) throw err;
    throw new Error(`The entry ${node.id} was created in the world register, but not its article: ${explain(err)} Write it again with this worldId.`, { cause: err });
  }
  return { id, worldId: node?.id ?? null, node };
}

/** Writes an article takes: a place, organization or person also has its entry */
export const codexWrites = ({ type, worldId }: Pick<CodexArgs, 'type' | 'worldId'>): number => (worldId || isWorldType(type) ? 2 : 1);

export function codexTools({ session, budget }: ToolContext): Tool[] {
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
          return { text: `# ${item.payload.title} [${item.payload.type}, ${reach(item)}]${summary}\n\n${docToMarkdown(item.payload.doc)}${originHint(...articleRows(item))}` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'codex_write',
      title: 'Write a codex article',
      description: `Creates a codex article (DM roles): background, history, lore, deities, peoples, or the long description of a place, organization or person. Text in Markdown (headings, lists, tables, bold, italic, links). visibility gm: DM roles only; party: every member. The article of a place, organization or person always has an entry in the world register, which says where it belongs: worldId names the existing one, otherwise a new one is created with it (connect it with world_save). To enter many of them with their texts, use world_save with "article". Types: ${WIKI_TYPES.join(', ')}.`,
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, ...CODEX_PROPERTIES }, required: ['campaign', 'title', 'type', 'text'], additionalProperties: false },
      // Takes its writes itself: with an entry they are two
      writes: () => 0,
      async call(input) {
        only(input, ['campaign', ...CODEX_ARG_KEYS]);
        const publicId = campaignArg(input);
        const args = parseCodexArgs(input);
        try {
          const open = await openCodex(session, publicId);
          const state = codexWrites(args) > 1 ? await loadWorldState(open) : { nodes: [], readers: () => undefined };
          budget.take(codexWrites(args));
          const { id, worldId } = await writeCodexArticle(open, state, args);
          const about = !worldId ? '' : args.worldId ? `, linked to @[world:${worldId}]` : `, with the new entry @[world:${worldId}] in the world register. It belongs nowhere yet: connect it with world_save when you know where`;
          return { text: `Created codex article ${id} "${args.title}" (${args.visibility})${about}.` };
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
          requireConfirmed(...articleRows(item));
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
