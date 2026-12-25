/**
 * World register tools (plan 20261215_plan_claude_mcp_server.md, focus of
 * 2026-12-15): list places, organizations and persons, and create missing
 * ones (DM roles) without duplicates, so a migrated document links every
 * place it mentions once. Saving goes through `saveWorldNode`, the same
 * function the world page uses, but never touches the rows that hide links
 * from players (`world_secret`): what would need one is refused before
 * anything is written and stays an action in the app.
 */
import type { Tool } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, flag, only, optionalId, text } from '../input';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';
import { HiddenLinksError, loadWorldNodes, matchesKind, saveWorldNode, type WorldKind, type WorldNode, type WorldNodeInput } from '../../../src/lib/world';
import { fitsWithoutRow, splitLinks, type NodeLinks, type VisibilityOf } from '../../../src/lib/world/links';
import { WORLD_LIMITS, WORLD_TYPES, type WorldType } from '../../../src/lib/world/node';
import type { PlainObject } from '../../../src/lib/validate';
import type { OpenCampaign } from '../session';
import { explain, requireDm, type ToolContext } from './context';

const KINDS: readonly WorldKind[] = ['any', 'place', 'group', 'person'];

/** Same name, ignoring case, accents and extra spaces */
export const sameName = (a: string, b: string): boolean => {
  const norm = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return norm(a) === norm(b);
};

/** A node of the same name in the same kind (place, group or person), if any */
export function findDuplicate(nodes: readonly WorldNode[], title: string, type: string): WorldNode | null {
  const kind: WorldKind = matchesKind(type, 'place') ? 'place' : matchesKind(type, 'group') ? 'group' : 'person';
  return nodes.find((node) => matchesKind(node.payload.type, kind) && sameName(node.payload.title, title)) ?? null;
}

/** "Name (type) in Parent" lines for the model, with ids */
export function describeNodes(nodes: readonly WorldNode[]): string {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return nodes
    .map((node) => {
      const parent = node.payload.parentId ? byId.get(node.payload.parentId) : undefined;
      const where = parent ? ` in "${parent.payload.title}"` : node.payload.parentId ? ` in ${node.payload.parentId}` : '';
      const summary = node.payload.summary ? ` — ${node.payload.summary}` : '';
      return `- ${node.id}: "${node.payload.title}" (${node.payload.type}, ${node.visibility})${where}${summary}`;
    })
    .join('\n');
}

export const WORLD_ARG_KEYS = ['title', 'type', 'parentId', 'summary', 'visibility', 'allowDuplicate', 'ai'] as const;

export const WORLD_PROPERTIES = {
  title: { type: 'string', maxLength: WORLD_LIMITS.title },
  type: { type: 'string', enum: [...WORLD_TYPES] },
  parentId: { type: 'string', description: 'Id of the node it lies in or belongs to (from world_list or world_create). A party node needs a parent every member reads.' },
  summary: { type: 'string', maxLength: WORLD_LIMITS.summary, description: 'Short description, plain text.' },
  visibility: { type: 'string', enum: ['gm', 'party'], description: 'gm: DM roles only (unknown to the players); party: every member. Default gm.' },
  allowDuplicate: { type: 'boolean' },
  ...AI_PROPERTY,
} as const;

export interface WorldArgs {
  title: string;
  type: WorldType;
  parentId: string | null;
  summary: string;
  visibility: 'gm' | 'party';
  allowDuplicate: boolean;
  /** Undefined: the caller's default stage */
  ai?: AiStage;
}

/** The arguments of a new node; the caller has rejected unknown keys */
export function parseWorldArgs(input: PlainObject): WorldArgs {
  return {
    title: text(input, 'title', WORLD_LIMITS.title),
    type: choice(input, 'type', WORLD_TYPES),
    parentId: optionalId(input, 'parentId'),
    summary: text(input, 'summary', WORLD_LIMITS.summary, false),
    visibility: choice(input, 'visibility', ['gm', 'party'] as const, 'gm'),
    allowDuplicate: flag(input, 'allowDuplicate'),
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
}

/** What the model tells the member when players would have to be kept from a link */
export const HIDDEN_LINK_TEXT =
  'Nothing was written: every member reads this world entry, but the place above it or its codex article is for DM roles only. Hiding such a link from the players is done in the app, on the world page. Otherwise use visibility gm for the entry, or a parent and article every member reads.';

/** Refuses links of an entry the assistant could not store; `previous` is the stored node */
export function refuseHiddenLinks(visibility: 'gm' | 'party', links: NodeLinks, previous: WorldNode | null, visibilityOf: VisibilityOf): void {
  if (!fitsWithoutRow(splitLinks(visibility, links, previous?.stored ?? null, visibilityOf), previous)) throw new Error(HIDDEN_LINK_TEXT);
}

/** Every write of the assistant to the world register */
export async function saveNode(open: OpenCampaign, input: Omit<WorldNodeInput, 'campaignId'>, previous: WorldNode | null, visibilityOf?: VisibilityOf): Promise<string> {
  try {
    return await saveWorldNode({ campaignId: open.summary.id, ...input }, previous, open.keys, open.identity, { rowLocked: true, ...(visibilityOf ? { visibilityOf } : {}) });
  } catch (err) {
    if (err instanceof HiddenLinksError) throw new Error(HIDDEN_LINK_TEXT, { cause: err });
    throw err;
  }
}

/**
 * Creates a node unless one of the same name and kind exists (DM roles have
 * been checked). A new node is added to `nodes`, so later calls see it.
 */
export async function createWorldEntry(open: OpenCampaign, nodes: WorldNode[], args: WorldArgs, stage: AiStage = 'generated'): Promise<{ node: WorldNode; created: boolean }> {
  if (args.parentId && !nodes.some((node) => node.id === args.parentId)) throw new Error('The parent id is not in the world register. Use world_list.');
  const existing = args.allowDuplicate ? null : findDuplicate(nodes, args.title, args.type);
  if (existing) return { node: existing, created: false };
  const { title, type, parentId, summary, visibility } = args;
  const ai = args.ai ?? stage;
  const id = await saveNode(open, { title, type, parentId, summary, visibility, ai }, null);
  const node: WorldNode = { id, visibility, updatedAt: new Date().toISOString(), payload: { v: 1, title, type, parentId, summary, wikiId: null, ai } };
  nodes.push(node);
  return { node, created: true };
}

export function worldTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'world_list',
      title: 'List world register',
      description: 'Lists the places, organizations and persons of the world register the user can read, with id, type, visibility, parent and summary. Filter by kind (place, group, person) and words in name or summary. Call it before creating nodes and to find ids for @[world:<id>] mentions.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          kind: { type: 'string', enum: [...KINDS], description: 'Only places, groups (organizations) or persons; default any.' },
          query: { type: 'string', description: 'Words that must appear in name or summary.' },
        },
        required: ['campaign'],
        additionalProperties: false,
      },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'kind', 'query']);
        const publicId = campaignArg(input);
        const kind = choice(input, 'kind', KINDS, 'any');
        const query = text(input, 'query', 200, false).toLowerCase();
        try {
          const open = await session.open(publicId);
          const nodes = (await loadWorldNodes(open.summary.id, open.keys, open.identity))
            .filter((node) => matchesKind(node.payload.type, kind))
            .filter((node) => query.split(/\s+/).filter(Boolean).every((word) => `${node.payload.title} ${node.payload.summary}`.toLowerCase().includes(word)));
          return { text: nodes.length ? describeNodes(nodes) : 'No matching entries.' };
        } catch (err) {
          return { text: explain(err), isError: true };
        }
      },
    },
    {
      name: 'world_create',
      title: 'Create world register entry',
      description: `Creates a place, organization or person in the world register (DM roles). Returns the id to use in @[world:<id>] mentions. If an entry of the same name and kind exists, returns that one instead, unless allowDuplicate is true. Create parents first. Types: ${WORLD_TYPES.join(', ')}.`,
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, ...WORLD_PROPERTIES }, required: ['campaign', 'title', 'type'], additionalProperties: false },
      async call(input) {
        only(input, ['campaign', ...WORLD_ARG_KEYS]);
        const publicId = campaignArg(input);
        const args = parseWorldArgs(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const nodes = await loadWorldNodes(open.summary.id, open.keys, open.identity);
          const { node, created } = await createWorldEntry(open, nodes, args);
          if (!created) return { text: `Already exists: ${node.id} "${node.payload.title}" (${node.payload.type}). Use this id.` };
          return { text: `Created ${node.id} "${node.payload.title}" (${node.payload.type}, ${node.visibility}). Mention it as @[world:${node.id}].` };
        } catch (err) {
          return { text: explain(err), isError: true };
        }
      },
    },
  ];
}
