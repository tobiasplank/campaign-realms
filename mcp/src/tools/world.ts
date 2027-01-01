/**
 * World register tools (plan 20261215_plan_claude_mcp_server.md, focus of
 * 2026-12-15; places and organizations, stage 4): the register as the two
 * trees of the page, by geography and by organization, and saving many
 * entries at once (DM roles, worldPlan.ts), so a migrated document links
 * every place it mentions once.
 */
import type { Tool } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, choice, InputError, only, optionalId, text } from '../input';
import { isObject } from '../../../src/lib/validate';
import { buildWorldGraph, contentVisibility, loadWorldNodes, matchesKind, nodeRows, type WorldKind, type WorldNode, type WorldTreeNode } from '../../../src/lib/world';
import { loadWorldCharacters } from '../../../src/lib/world/characters';
import { WORLD_TYPES } from '../../../src/lib/world/node';
import { hiddenRanks, type TieBearer } from '../../../src/lib/world/ties';
import { buildWorldView, characterNode, entryIn, onlyKind, type WorldCharacter, type WorldViewKind } from '../../../src/lib/world/views';
import { explain, requireDm, type ToolContext } from './context';
import { originTag } from '../origin';
import { applyWorld, KEY_PATTERN, loadWorldState, parseWorldItems, planWorld, withoutLostArticle, WORLD_PROPERTIES } from './worldPlan';

const KINDS: readonly WorldKind[] = ['any', 'place', 'group', 'person'];
const VIEWS = ['geographic', 'organizational'] as const satisfies readonly WorldViewKind[];
/** Entries of one call: enough for a document, and the answer stays readable */
export const SAVE_MAX = 50;

const DM_ONLY = 'known to DMs only';
const quoted = (title: string) => `"${title.replace(/\s+/g, ' ')}"`;

/** What the lines need of the whole register */
export interface Register {
  byId: ReadonlyMap<string, WorldNode>;
  bearers: readonly TieBearer[];
  isDm: boolean;
}

export const registerOf = (nodes: readonly WorldNode[], characters: readonly WorldCharacter[], isDm: boolean): Register => ({ byId: new Map(nodes.map((node) => [node.id, node])), bearers: [...nodes, ...characters.map(characterNode)], isDm });

/**
 * One entry with what it belongs to. What stands in the tree above it is
 * left out: `shown` names it. `again`: said in full further up already.
 */
export function describeEntry(node: WorldNode, { byId, bearers, isDm }: Register, shown: { above?: WorldNode; rank?: string; again?: boolean } = {}): string {
  const link = (id: string, more: readonly (string | false | undefined)[] = [], secret = false) => {
    const target = byId.get(id);
    if (!target) return [];
    const hidden = node.visibility === 'party' && (secret || target.visibility === 'gm');
    const notes = [...more, hidden && DM_ONLY].filter(Boolean);
    return [`${quoted(target.payload.title)} ${target.id}${notes.length ? ` (${notes.join(', ')})` : ''}`];
  };
  const { title, type, parentId, summary, wikiId } = node.payload;
  const { ties, character } = node;
  const said = [character ? 'player character' : type, ...(character ? [] : [node.visibility]), ...(shown.rank ? [`rank ${quoted(shown.rank)}`] : [])];
  const head = `${character ? `@[character:${node.id}]` : node.id} ${quoted(title)} (${said.join(', ')})`;
  if (shown.again) return `${head}, see above`;
  const parts: string[] = [];
  const add = (label: string, links: string[]) => void (links.length && parts.push(`${label} ${links.join(', ')}`));
  if (!ties && parentId && parentId !== shown.above?.id) add('in', link(parentId));
  if (ties) {
    add('at', ties.places.filter((id) => id !== shown.above?.id).flatMap((id) => link(id, [id === ties.seat && 'seat'])));
    if (ties.partOf && ties.partOf !== shown.above?.id) add('part of', link(ties.partOf));
    add('member of', ties.member.filter(({ id }) => id !== shown.above?.id).flatMap(({ id, rank, secret }) => link(id, [rank && `rank ${quoted(rank)}`], secret)));
    if (ties.ranks.length) {
      const isHidden = isDm && node.visibility === 'party' ? hiddenRanks(node, bearers) : () => false;
      parts.push(`ranks, highest first: ${ties.ranks.map((rank) => `${quoted(rank)}${isHidden(rank) ? ` (${DM_ONLY})` : ''}`).join(', ')}`);
    }
  }
  if (wikiId) parts.push(`codex article ${wikiId}`);
  return `${head}${parts.length ? `; ${parts.join('; ')}` : ''}${summary ? `: ${summary.replace(/\s+/g, ' ')}` : ''}${originTag(...nodeRows(node))}`;
}

export const describeNodes = (nodes: readonly WorldNode[], register: Register): string => nodes.map((node) => `- ${describeEntry(node, register)}`).join('\n');

/** A tree of the page as indented lines */
export function describeTree(tree: readonly WorldTreeNode[], loose: readonly WorldNode[], register: Register): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  const add = ({ node, children, membership }: WorldTreeNode, above: WorldNode | undefined, depth: number) => {
    const isPerson = matchesKind(node.payload.type, 'person');
    const secret = above && node.visibility === 'party' && (above.visibility === 'gm' || membership?.secret);
    lines.push(`${'  '.repeat(depth)}- ${describeEntry(node, register, { above, rank: membership?.rank, again: isPerson && seen.has(node.id) })}${secret ? ` [that it belongs here is ${DM_ONLY}]` : ''}`);
    seen.add(node.id);
    for (const child of children) add(child, node, depth + 1);
  };
  for (const entry of tree) add(entry, undefined, 0);
  if (loose.length) lines.push('- without one:', ...loose.map((node) => `  - ${describeEntry(node, register)}`));
  return lines.join('\n');
}

const HEADS: Record<WorldViewKind, string> = { geographic: 'By geography (places inside places, with the persons there; organizations are not in this view):', organizational: 'By organization (organizations below each other, with their members by rank; places are not in this view):' };

export function worldTools({ session, budget }: ToolContext): Tool[] {
  return [
    {
      name: 'world_list',
      title: 'List world register',
      description:
        'Shows the places, organizations and persons of the world register the user can read, with ids, as two indented trees: "geographic" (places inside places, persons and player characters where they are) and "organizational" (organizations below each other, members with their ranks). Without "view" both. "branch" shows only one entry with everything below it. "query" searches names and summaries in the whole register and gives a plain list. What only DM roles know is marked. Call it before saving entries and to find ids for @[world:<id>] mentions.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          view: { type: 'string', enum: [...VIEWS], description: 'Only this tree; default both.' },
          branch: { type: 'string', description: 'Id of a place or organization: only what stands below it.' },
          kind: { type: 'string', enum: [...KINDS], description: 'Only places, groups (organizations) or persons, with what they stand in; default any.' },
          query: { type: 'string', description: 'Words that must appear in name or summary.' },
        },
        required: ['campaign'],
        additionalProperties: false,
      },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'view', 'branch', 'kind', 'query']);
        const publicId = campaignArg(input);
        const view = input.view === undefined ? null : choice(input, 'view', VIEWS);
        const branch = optionalId(input, 'branch');
        const kind = choice(input, 'kind', KINDS, 'any');
        const words = text(input, 'query', 200, false).toLowerCase().split(/\s+/).filter(Boolean);
        if (words.length && (view || branch)) throw new InputError('Give either "query" or "view" and "branch".');
        try {
          const open = await session.open(publicId);
          const [stored, characters, readers] = await Promise.all([loadWorldNodes(open.summary.id, open.keys, open.identity), loadWorldCharacters(open.summary.id, open.keys, open.identity), contentVisibility(open.summary.id)]);
          const nodes = stored.map((node) => withoutLostArticle(node, (id) => readers.get(id)));
          const register = registerOf(nodes, characters, Boolean(open.keys.keys.dm));
          if (words.length) {
            const found = [...nodes, ...characters.map(characterNode)].filter(({ payload }) => matchesKind(payload.type, kind) && words.every((word) => `${payload.title} ${payload.summary}`.toLowerCase().includes(word)));
            return { text: found.length ? describeNodes(found, register) : 'No matching entries.' };
          }
          const graph = buildWorldGraph(nodes, 'en');
          const start = branch ? graph.byId.get(branch) : null;
          if (start === undefined) return { text: 'The branch is not in the world register. Use world_list without it.', isError: true };
          if (start && matchesKind(start.payload.type, 'person')) return { text: describeNodes([start], register) };
          const wanted: readonly WorldViewKind[] = start ? [matchesKind(start.payload.type, 'place') ? 'geographic' : 'organizational'] : view ? [view] : VIEWS;
          if (start && view && view !== wanted[0]) return { text: `This entry stands in the view "${wanted[0]}".`, isError: true };
          const parts = wanted.flatMap((name) => {
            const { tree, loose } = buildWorldView(graph, characters, name, 'en');
            const from = start ? entryIn(tree, start.id) : null;
            const lines = describeTree(onlyKind(start ? (from ? [from] : []) : tree, kind), start ? [] : loose.filter((node) => matchesKind(node.payload.type, kind)), register);
            return lines ? [`${HEADS[name]}\n${lines}`] : [];
          });
          return { text: parts.length ? parts.join('\n\n') : 'No matching entries.' };
        } catch (err) {
          return { text: explain(err), isError: true };
        }
      },
    },
    {
      name: 'world_save',
      title: 'Save world register entries',
      description: `Creates and changes up to ${SAVE_MAX} places, organizations and persons of the world register in one call (DM roles), in any order: give new ones a short "key" and name them by it. Places lie in a place (parentId). Organizations have places, a seat, an organization above (partOf) and ranks. Persons have places and organizations with their rank there (memberOf). "article" adds a longer text as codex article. If an entry of the same name and kind exists, it is reused unchanged; to change it, give its "id". Everything is checked before the first write; with a problem nothing is written. Memberships only DMs know of, moving an entry between readers and deleting are done in the app. Returns the ids for @[world:<id>] mentions. Types: ${WORLD_TYPES.join(', ')}.`,
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          entries: { type: 'array', minItems: 1, maxItems: SAVE_MAX, items: { type: 'object', properties: { key: { type: 'string', pattern: KEY_PATTERN.source, description: 'Short name of this entry for the others of this call, such as "mill".' }, ...WORLD_PROPERTIES }, additionalProperties: false } },
        },
        required: ['campaign', 'entries'],
        additionalProperties: false,
      },
      // Takes its writes itself, once the plan passed every check
      writes: () => 0,
      async call(input) {
        only(input, ['campaign', 'entries']);
        const publicId = campaignArg(input);
        const { entries } = input;
        if (!Array.isArray(entries) || entries.length === 0 || entries.length > SAVE_MAX || !entries.every(isObject)) throw new InputError(`"entries" must be a list of 1 to ${SAVE_MAX} objects.`);
        const refuse = (problems: readonly string[]) => ({ text: `Nothing was written. Fix these entries:\n${problems.map((problem) => `- ${problem}`).join('\n')}`, isError: true });
        const where = (at: number) => `entries[${at}]`;
        const problems: string[] = [];
        const items = parseWorldItems(entries, problems, where);
        if (problems.length) return refuse(problems);
        const [report, failed]: [string[], string[]] = [[], []];
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const plan = planWorld(items, await loadWorldState(open), Boolean(open.summary.modules.codex), 'generated', where);
          if (plan.problems.length) return refuse(plan.problems);
          budget.take(plan.writes);
          await applyWorld(open, plan, 'generated', report, failed);
        } catch (err) {
          failed.push(explain(err));
        }
        const done = report.length ? report.map((line) => `- ${line}`).join('\n') : 'Nothing was written.';
        return { text: failed.length ? `${done}\n\nFailed:\n${failed.map((line) => `- ${line}`).join('\n')}` : done, isError: failed.length > 0 };
      },
    },
  ];
}
