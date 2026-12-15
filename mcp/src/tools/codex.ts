/**
 * Codex tools (plan 20261215_plan_claude_mcp_server.md, M2): DM roles list,
 * read, write and extend codex articles (lore, history, persons, places with
 * a longer text). Texts come as Markdown and go through `markdownToDoc` and
 * the codex's own parser and `saveWikiEntry`. An article may be linked to a
 * world register node, the way the codex page links them.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, only, optionalId, text } from '../input';
import { cleanWikiPayload, newWikiPayload, WIKI_LIMITS, WIKI_TYPES, type WikiType } from '../../../src/lib/wiki/entry';
import { parseWikiDoc, WIKI_DOC_LIMITS } from '../../../src/lib/wiki/doc';
import { fetchWikiRecipients, loadWiki, saveWikiEntry, type OpenWikiItem } from '../../../src/lib/wiki/store';
import { loadWorldNodes, saveWorldNode } from '../../../src/lib/world';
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
            structured: { articles: found.map((item) => ({ id: item.id, title: item.payload.title, type: item.payload.type, visibility: item.visibility })) },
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
          return { text: `# ${item.payload.title} [${item.payload.type}, ${reach(item)}]${summary}\n\n${docToMarkdown(item.payload.doc)}`, structured: { id: item.id } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'codex_write',
      title: 'Write a codex article',
      description: `Creates a codex article (DM roles): background, history, lore, deities, peoples, or the long description of a place, organization or person. Text in Markdown (headings, lists, bold, italic, links). visibility gm: DM roles only; party: every member. worldId links the article to a world register node (create the node first with world_create). Types: ${WIKI_TYPES.join(', ')}.`,
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          title: { type: 'string', maxLength: WIKI_LIMITS.title },
          type: { type: 'string', enum: [...WIKI_TYPES] },
          summary: { type: 'string', maxLength: WIKI_LIMITS.summary, description: 'Short text under the title and in lists.' },
          text: { type: 'string', maxLength: WIKI_DOC_LIMITS.text, description: 'Article text in Markdown.' },
          visibility: { type: 'string', enum: ['gm', 'party'], description: 'Default gm.' },
          worldId: { type: 'string', description: 'World register node this article describes.' },
        },
        required: ['campaign', 'title', 'type', 'text'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'title', 'type', 'summary', 'text', 'visibility', 'worldId']);
        const publicId = campaignArg(input);
        const title = text(input, 'title', WIKI_LIMITS.title);
        const type: WikiType = choice(input, 'type', WIKI_TYPES);
        const summary = text(input, 'summary', WIKI_LIMITS.summary, false);
        const markdown = text(input, 'text', WIKI_DOC_LIMITS.text);
        const visibility = choice(input, 'visibility', ['gm', 'party'] as const, 'gm');
        const worldId = optionalId(input, 'worldId');
        const doc = parseWikiDoc(markdownToDoc(markdown));
        if (!doc) return fail('The text is too long or uses formatting the codex does not support.');
        try {
          const open = await openCodex(session, publicId);
          const nodes = worldId ? await loadWorldNodes(open.summary.id, open.keys, open.identity) : [];
          const node = worldId ? nodes.find((entry) => entry.id === worldId) : undefined;
          if (worldId && !node) return fail('worldId is not in the world register. Use world_list.');
          if (node?.payload.wikiId) return fail(`The world node is already linked to codex article ${node.payload.wikiId}; extend that one with codex_append.`);
          const wiki = await loadWiki(open.summary.id, open.keys, open.identity);
          const id = uuidV7();
          const payload = cleanWikiPayload({ ...newWikiPayload(id, title), type, ...(summary ? { summary } : {}), doc }, id);
          const recipients = await fetchWikiRecipients(open.summary.id, open.identity);
          await saveWikiEntry({ campaignId: open.summary.id, payload, visibility, previous: null, id, reserved: wiki.fragmentIds }, recipients, open.keys, open.identity);
          if (node) {
            const visible = node.visibility === 'party' ? 'party' : 'gm';
            await saveWorldNode({ campaignId: open.summary.id, title: node.payload.title, type: node.payload.type, parentId: node.payload.parentId, summary: node.payload.summary, wikiId: id, visibility: visible }, node, open.keys, open.identity);
          }
          return { text: `Created codex article ${id} "${title}" (${visibility})${node ? `, linked to @[world:${node.id}]` : ''}.`, structured: { id } };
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
        properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string' }, text: { type: 'string', maxLength: WIKI_DOC_LIMITS.text } },
        required: ['campaign', 'id', 'text'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'id', 'text']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        const markdown = text(input, 'text', WIKI_DOC_LIMITS.text);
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
          await saveWikiEntry({ campaignId: open.summary.id, payload: { ...item.payload, doc }, visibility, previous: item, id: item.id, reserved: wiki.fragmentIds }, recipients, open.keys, open.identity);
          return { text: `Extended codex article ${item.id}.`, structured: { id: item.id } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
