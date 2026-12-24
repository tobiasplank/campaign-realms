/**
 * Moving a document into a campaign in one confirmed step (plan
 * 20261215_plan_claude_mcp_server.md, focus of 2026-12-15): `import_apply`
 * takes the plan the user agreed to and writes it in order. World register
 * nodes come first (parents before children, existing ones of the same
 * name reused), then journal entries, planning entries, quest drafts and
 * codex articles. Inside the plan, nodes are named by short keys; texts
 * mention them as `@[world:<key>]` and id fields name them by key, and both
 * become the real ids before saving. Every item is checked before anything
 * is written; each write goes through the same functions as the single
 * tools.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, InputError, only } from '../input';
import { isObject, isUuid, type PlainObject } from '../../../src/lib/validate';
import { contentVisibility, loadWorldNodes, type WorldNode } from '../../../src/lib/world';
import type { VisibilityOf } from '../../../src/lib/world/links';
import { createWorldEntry, findDuplicate, parseWorldArgs, refuseHiddenLinks, WORLD_ARG_KEYS, WORLD_PROPERTIES } from './world';
import { JOURNAL_ARG_KEYS, JOURNAL_PROPERTIES, parseJournalArgs, writeJournalEntry } from './journal';
import { parsePlanArgs, PLAN_ARG_KEYS, PLAN_PROPERTIES, writePlanEntry } from './planning';
import { createQuestDraft, parseQuestArgs, QUEST_ARG_KEYS, QUEST_PROPERTIES } from './quests';
import { CODEX_ARG_KEYS, CODEX_PROPERTIES, parseCodexArgs, writeCodexArticle } from './codex';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';

/** Imported items come from the member's own document: `assisted` unless an item names its stage */
const IMPORTED: AiStage = 'assisted';
import { explain, requireDm, requireModule, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

export const KEY_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/;
const ID_FIELDS = ['parentId', 'placeId', 'originId', 'worldId'] as const;
const ID_LISTS = ['involvedIds', 'rivalIds'] as const;
const TOKEN = /@\[world:([^\]\s]{1,64})\]/g;
const LIMITS = { world: 200, journal: 100, planning: 100, quests: 100, codex: 100 } as const;
type Section = keyof typeof LIMITS;

const ITEM_KEYS: Record<Exclude<Section, 'world'>, readonly string[]> = {
  journal: JOURNAL_ARG_KEYS,
  planning: PLAN_ARG_KEYS,
  quests: QUEST_ARG_KEYS,
  codex: CODEX_ARG_KEYS,
};

/**
 * The item with world keys replaced by ids: whole values of the id fields
 * and `@[world:<key>]` tokens in every text. `unknown` lists references
 * that are neither a key of the plan nor an id.
 */
export function resolveKeys(item: PlainObject, keys: ReadonlyMap<string, string>): { item: PlainObject; unknown: string[] } {
  const unknown: string[] = [];
  const id = (value: string): string => {
    const found = keys.get(value);
    if (found) return found;
    if (!isUuid(value)) unknown.push(value);
    return value;
  };
  const texts = (value: string): string => value.replace(TOKEN, (_token, ref: string) => `@[world:${id(ref)}]`);
  const resolved: PlainObject = {};
  for (const [field, value] of Object.entries(item)) {
    if ((ID_FIELDS as readonly string[]).includes(field) && typeof value === 'string') resolved[field] = id(value);
    else if ((ID_LISTS as readonly string[]).includes(field) && Array.isArray(value)) resolved[field] = value.map((entry) => (typeof entry === 'string' ? id(entry) : entry));
    else if (typeof value === 'string') resolved[field] = texts(value);
    else if (Array.isArray(value)) resolved[field] = value.map((entry) => (typeof entry === 'string' ? texts(entry) : entry));
    else resolved[field] = value;
  }
  return { item: resolved, unknown };
}

/** World items in an order where every parent named by key comes first; null on a cycle */
export function worldOrder(items: readonly { key: string; parent: string | null }[]): number[] | null {
  const index = new Map(items.map((item, at) => [item.key, at]));
  const order: number[] = [];
  const state = new Map<number, 'visiting' | 'done'>();
  const visit = (at: number): boolean => {
    if (state.get(at) === 'done') return true;
    if (state.get(at) === 'visiting') return false;
    state.set(at, 'visiting');
    const parent = items[at].parent;
    const parentAt = parent === null ? undefined : index.get(parent);
    if (parentAt !== undefined && !visit(parentAt)) return false;
    state.set(at, 'done');
    order.push(at);
    return true;
  };
  return items.every((_item, at) => visit(at)) ? order : null;
}

/**
 * Items whose links players would have to be kept from: the assistant can't
 * hide them, so the whole plan is refused before its first write. Follows
 * the plan as it will be written, reused nodes included.
 */
export function hiddenLinkProblems(world: readonly { key: string; raw: PlainObject }[], order: readonly number[], codex: readonly PlainObject[], stored: readonly WorldNode[], visibilityOf: VisibilityOf): string[] {
  const nodes = [...stored];
  const ids = new Map<string, string>();
  const planned = new Map<string, 'gm' | 'party'>();
  const readers: VisibilityOf = (id) => planned.get(id) ?? visibilityOf(id);
  const problems: string[] = [];
  const check = (where: string, work: () => void) => {
    try {
      work();
    } catch (err) {
      problems.push(`${where}: ${explain(err)}`);
    }
  };
  for (const at of order) {
    const args = parseWorldArgs(resolveKeys(world[at].raw, ids).item);
    const known = args.allowDuplicate ? null : findDuplicate(nodes, args.title, args.type);
    const id = known?.id ?? crypto.randomUUID();
    ids.set(world[at].key, id);
    if (known) continue;
    planned.set(id, args.visibility);
    const { title, type, parentId, summary, visibility } = args;
    nodes.push({ id, visibility, updatedAt: '', payload: { v: 1, title, type, parentId, summary, wikiId: null } });
    check(`world[${at}]`, () => refuseHiddenLinks(visibility, { parentId, wikiId: null }, null, readers));
  }
  codex.forEach((raw, at) => {
    const args = parseCodexArgs(resolveKeys(raw, ids).item);
    const node = nodes.find((entry) => entry.id === args.worldId);
    if (!node) return;
    const article = crypto.randomUUID();
    planned.set(article, args.visibility);
    check(`codex[${at}]`, () => refuseHiddenLinks(node.visibility === 'gm' ? 'gm' : 'party', { parentId: node.payload.parentId, wikiId: article }, node, readers));
  });
  return problems;
}

function listOf(input: PlainObject, section: Section): PlainObject[] {
  const value = input[section];
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > LIMITS[section]) throw new InputError(`"${section}" must be a list of at most ${LIMITS[section]} items.`);
  return value.map((item, at) => {
    if (!isObject(item)) throw new InputError(`${section}[${at}] must be an object.`);
    return item;
  });
}

interface WorldItem {
  key: string;
  parent: string | null;
  raw: PlainObject;
}

function worldItems(list: readonly PlainObject[]): WorldItem[] {
  const seen = new Set<string>();
  return list.map((raw, at) => {
    if (!hasOnlyKeys(raw, ['key', ...WORLD_ARG_KEYS])) throw new InputError(`world[${at}]: unknown fields. Allowed: key, ${WORLD_ARG_KEYS.join(', ')}.`);
    const key = raw.key;
    if (typeof key !== 'string' || !KEY_PATTERN.test(key)) throw new InputError(`world[${at}]: "key" must be a short lowercase key such as "mill" or "hanna-miller".`);
    if (seen.has(key)) throw new InputError(`world[${at}]: the key "${key}" is used twice.`);
    seen.add(key);
    const parent = typeof raw.parentId === 'string' && !isUuid(raw.parentId) ? raw.parentId : null;
    const { key: _key, ...rest } = raw;
    return { key, parent, raw: rest };
  });
}

const hasOnlyKeys = (value: PlainObject, keys: readonly string[]): boolean => Object.keys(value).every((key) => keys.includes(key));

const itemSchema = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false });

export function importTools({ session, budget }: ToolContext): Tool[] {
  return [
    {
      name: 'import_apply',
      title: 'Write a confirmed import plan',
      description:
        'Writes a plan the user confirmed, in one step: world register nodes first (each with a short "key"; parentId may name another key; same-named existing nodes are reused), then journal entries, planning entries, quest drafts and codex articles. In texts mention nodes as @[world:<key>] (or @[world:<id>] for existing ones); placeId, originId, worldId, involvedIds and rivalIds take keys or ids too. The fields of each item are those of world_create, journal_write, plan_write, quest_create and codex_write. Everything is checked before anything is written. World, planning, quests and codex need a DM role.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          world: { type: 'array', maxItems: LIMITS.world, items: itemSchema({ key: { type: 'string', pattern: KEY_PATTERN.source }, ...WORLD_PROPERTIES }, ['key', 'title', 'type']) },
          journal: { type: 'array', maxItems: LIMITS.journal, items: itemSchema({ ...JOURNAL_PROPERTIES }, ['scope', 'title', 'text']) },
          planning: { type: 'array', maxItems: LIMITS.planning, items: itemSchema({ ...PLAN_PROPERTIES }, ['type', 'title', 'text']) },
          quests: { type: 'array', maxItems: LIMITS.quests, items: itemSchema({ ...QUEST_PROPERTIES }, ['title']) },
          codex: { type: 'array', maxItems: LIMITS.codex, items: itemSchema({ ...CODEX_PROPERTIES }, ['title', 'type', 'text']) },
        },
        required: ['campaign'],
        additionalProperties: false,
      },
      // Takes one write per item itself, once the plan passed every check
      writes: () => 0,
      async call(input) {
        only(input, ['campaign', 'world', 'journal', 'planning', 'quests', 'codex']);
        const publicId = campaignArg(input);
        const world = worldItems(listOf(input, 'world'));
        const sections = (['journal', 'planning', 'quests', 'codex'] as const).map((section) => ({ section, items: listOf(input, section) }));
        if (world.length === 0 && sections.every(({ items }) => items.length === 0)) return fail('The plan is empty.');

        // Check everything first, with stand-in ids for the keys
        const order = worldOrder(world);
        if (!order) return fail('The parents of the world items form a cycle.');
        const standIns = new Map(world.map((item) => [item.key, crypto.randomUUID()]));
        const problems: string[] = [];
        const check = (where: string, raw: PlainObject, allowed: readonly string[], parse: (item: PlainObject) => unknown) => {
          if (!hasOnlyKeys(raw, allowed)) {
            problems.push(`${where}: unknown fields. Allowed: ${allowed.join(', ')}.`);
            return;
          }
          const { item, unknown } = resolveKeys(raw, standIns);
          if (unknown.length) {
            problems.push(`${where}: unknown world keys ${[...new Set(unknown)].join(', ')}.`);
            return;
          }
          try {
            parse(item);
          } catch (err) {
            problems.push(`${where}: ${explain(err)}`);
          }
        };
        world.forEach((item, at) => check(`world[${at}]`, item.raw, WORLD_ARG_KEYS, parseWorldArgs));
        const parsers = { journal: parseJournalArgs, planning: parsePlanArgs, quests: parseQuestArgs, codex: parseCodexArgs };
        for (const { section, items } of sections) items.forEach((raw, at) => check(`${section}[${at}]`, raw, ITEM_KEYS[section], parsers[section]));
        if (problems.length) return fail(`Nothing was written. Fix these items:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);

        try {
          budget.take(world.length + sections.reduce((sum, { items }) => sum + items.length, 0));
        } catch (err) {
          return fail(`Nothing was written. ${explain(err)}`);
        }
        const report: string[] = [];
        const failed: string[] = [];
        try {
          const open = await session.open(publicId);
          const dmNeeded = world.length > 0 || sections.some(({ section, items }) => section !== 'journal' && items.length > 0);
          if (dmNeeded) requireDm(open);
          const modules = { journal: 'journal', planning: 'planning', quests: 'quests', codex: 'codex' } as const;
          for (const { section, items } of sections) if (items.length) requireModule(open, modules[section]);

          const nodes = await loadWorldNodes(open.summary.id, open.keys, open.identity);
          const readers = await contentVisibility(open.summary.id);
          const hidden = hiddenLinkProblems(world, order, sections.find(({ section }) => section === 'codex')?.items ?? [], nodes, (id) => readers.get(id));
          if (hidden.length) return fail(`Fix these items:\n${hidden.map((problem) => `- ${problem}`).join('\n')}`);
          const ids = new Map<string, string>();
          for (const at of order) {
            const item = world[at];
            const { item: resolved } = resolveKeys(item.raw, ids);
            const { node, created } = await createWorldEntry(open, nodes, parseWorldArgs(resolved), IMPORTED);
            ids.set(item.key, node.id);
            report.push(`world ${item.key}: ${created ? 'created' : 'reused'} ${node.id} "${node.payload.title}"`);
          }
          // Fresh nodes with their stored handles, for codex links
          const stored = world.length ? await loadWorldNodes(open.summary.id, open.keys, open.identity) : nodes;

          for (const { section, items } of sections) {
            for (const [at, raw] of items.entries()) {
              const where = `${section}[${at}]`;
              try {
                const { item } = resolveKeys(raw, ids);
                if (section === 'journal') report.push(`${where}: journal entry ${await writeJournalEntry(open, parseJournalArgs(item), IMPORTED)}`);
                else if (section === 'planning') report.push(`${where}: planning entry ${(await writePlanEntry(open, parsePlanArgs(item), IMPORTED)).id}`);
                else if (section === 'quests') report.push(`${where}: quest draft ${await createQuestDraft(open, stored, parseQuestArgs(item), IMPORTED)}`);
                else report.push(`${where}: codex article ${await writeCodexArticle(open, stored, parseCodexArgs(item), IMPORTED)}`);
              } catch (err) {
                failed.push(`${where}: ${explain(err)}`);
              }
            }
          }
        } catch (err) {
          failed.push(explain(err));
        }
        const done = report.length ? `Written:\n${report.map((line) => `- ${line}`).join('\n')}` : 'Nothing was written.';
        const text = failed.length ? `${done}\n\nFailed (repeat these with the single tools):\n${failed.map((line) => `- ${line}`).join('\n')}` : done;
        return { text, isError: failed.length > 0 && report.length === 0 };
      },
    },
  ];
}
