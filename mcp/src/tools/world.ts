/**
 * World register tools (plan 20261215_plan_claude_mcp_server.md, focus of
 * 2026-12-15): list places, organizations and persons, and create missing
 * ones (DM roles) without duplicates, so a migrated document links every
 * place it mentions once. Saving goes through `saveWorldNode`, the same
 * function the world page uses.
 */
import type { Tool } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, flag, only, optionalId, text } from '../input';
import { loadWorldNodes, matchesKind, saveWorldNode, type WorldKind, type WorldNode } from '../../../src/lib/world';
import { WORLD_LIMITS, WORLD_TYPES } from '../../../src/lib/world/node';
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
      const where = parent ? ` in "${parent.payload.title}"` : '';
      const summary = node.payload.summary ? ` — ${node.payload.summary}` : '';
      return `- ${node.id}: "${node.payload.title}" (${node.payload.type}, ${node.visibility})${where}${summary}`;
    })
    .join('\n');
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
          return { text: nodes.length ? describeNodes(nodes) : 'No matching entries.', structured: { nodes: nodes.map((node) => ({ id: node.id, ...node.payload, visibility: node.visibility })) } };
        } catch (err) {
          return { text: explain(err), isError: true };
        }
      },
    },
    {
      name: 'world_create',
      title: 'Create world register entry',
      description: `Creates a place, organization or person in the world register (DM roles). Returns the id to use in @[world:<id>] mentions. If an entry of the same name and kind exists, returns that one instead, unless allowDuplicate is true. Create parents first. Types: ${WORLD_TYPES.join(', ')}.`,
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          title: { type: 'string', maxLength: WORLD_LIMITS.title },
          type: { type: 'string', enum: [...WORLD_TYPES] },
          parentId: { type: 'string', description: 'Id of the node it lies in or belongs to (from world_list or world_create).' },
          summary: { type: 'string', maxLength: WORLD_LIMITS.summary, description: 'Short description, plain text.' },
          visibility: { type: 'string', enum: ['gm', 'party'], description: 'gm: DM roles only (unknown to the players); party: every member. Default gm.' },
          allowDuplicate: { type: 'boolean' },
        },
        required: ['campaign', 'title', 'type'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'title', 'type', 'parentId', 'summary', 'visibility', 'allowDuplicate']);
        const publicId = campaignArg(input);
        const title = text(input, 'title', WORLD_LIMITS.title);
        const type = choice(input, 'type', WORLD_TYPES);
        const parentId = optionalId(input, 'parentId');
        const summary = text(input, 'summary', WORLD_LIMITS.summary, false);
        const visibility = choice(input, 'visibility', ['gm', 'party'] as const, 'gm');
        const allowDuplicate = flag(input, 'allowDuplicate');
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const nodes = await loadWorldNodes(open.summary.id, open.keys, open.identity);
          if (parentId && !nodes.some((node) => node.id === parentId)) return { text: 'The parent id is not in the world register. Use world_list.', isError: true };
          const existing = allowDuplicate ? null : findDuplicate(nodes, title, type);
          if (existing) return { text: `Already exists: ${existing.id} "${existing.payload.title}" (${existing.payload.type}). Use this id.`, structured: { id: existing.id, created: false } };
          const id = await saveWorldNode({ campaignId: open.summary.id, title, type, parentId, summary, visibility }, null, open.keys, open.identity);
          return { text: `Created ${id} "${title}" (${type}, ${visibility}). Mention it as @[world:${id}].`, structured: { id, created: true } };
        } catch (err) {
          return { text: explain(err), isError: true };
        }
      },
    },
  ];
}
