/**
 * Moving a document into a campaign in one confirmed step (plan
 * 20261215_plan_claude_mcp_server.md, focus of 2026-12-15): `import_apply`
 * takes the plan the user agreed to and writes it in order. World register
 * nodes come first (worldPlan.ts: what others name first, existing ones of
 * the same name reused), then journal entries, planning entries, quest drafts and
 * codex articles. Inside the plan, nodes are named by short keys; texts
 * mention them as `@[world:<key>]` and id fields name them by key, and both
 * become the real ids before saving. Every item is checked before anything
 * is written; each write goes through the same functions as the single
 * tools.
 */
import type { Tool, ToolResult } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, InputError, only } from '../input';
import { isObject, isUuid, type PlainObject } from '../../../src/lib/validate';
import type { WorldNode } from '../../../src/lib/world';
import type { VisibilityOf } from '../../../src/lib/world/links';
import { applyWorld, askedReaders, KEY_PATTERN, loadWorldState, parseWorldItems, planWorld, WORLD_PROPERTIES, type WorldState } from './worldPlan';
import { JOURNAL_ARG_KEYS, JOURNAL_PROPERTIES, parseJournalArgs, writeJournalEntry } from './journal';
import { parsePlanArgs, PLAN_ARG_KEYS, PLAN_PROPERTIES, writePlanEntry } from './planning';
import { createQuestDraft, parseQuestArgs, QUEST_ARG_KEYS, QUEST_PROPERTIES } from './quests';
import { CODEX_ARG_KEYS, CODEX_PROPERTIES, codexWrites, parseCodexArgs, planArticle, writeCodexArticle, type CodexArgs } from './codex';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';

/** Imported items come from the member's own document: `assisted` unless an item names its stage */
const IMPORTED: AiStage = 'assisted';
import { explain, requireDm, requireModule, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const ID_FIELDS = ['placeId', 'originId', 'worldId'] as const;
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

/** What articles of the plan would do wrong, each seeing the entries of those before it */
export function articleProblems(codex: readonly CodexArgs[], nodes: readonly WorldNode[], readers: VisibilityOf): string[] {
  const all = new Map(nodes.map((node) => [node.id, node]));
  return codex.flatMap((args, at) => {
    const { node, problem } = planArticle(args, [...all.values()], readers, IMPORTED);
    if (node) all.set(node.id, node);
    return problem ? [`codex[${at}]: ${problem}`] : [];
  });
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

const hasOnlyKeys = (value: PlainObject, keys: readonly string[]): boolean => Object.keys(value).every((key) => keys.includes(key));

function outcome(report: readonly string[], failed: readonly string[]): ToolResult {
  const done = report.length ? `Written:\n${report.map((line) => `- ${line}`).join('\n')}` : 'Nothing was written.';
  const text = failed.length ? `${done}\n\nFailed (repeat these with the single tools):\n${failed.map((line) => `- ${line}`).join('\n')}` : done;
  return { text, isError: failed.length > 0 && report.length === 0 };
}

const itemSchema = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false });

export function importTools({ session, budget }: ToolContext): Tool[] {
  return [
    {
      name: 'import_apply',
      title: 'Write a confirmed import plan',
      description:
        'Writes a plan the user confirmed, in one step: world register nodes first (each with a short "key", in any order; parentId, places, seat, partOf and memberOf name keys or ids; same-named existing nodes are reused, those with an "id" changed), then journal entries, planning entries, quest drafts and codex articles. In texts mention nodes as @[world:<key>] (or @[world:<id>] for existing ones); placeId, originId, worldId, involvedIds and rivalIds take keys or ids too. The fields of each item are those of world_save, journal_write, plan_write, quest_create and codex_write. Everything is checked before anything is written. World, planning, quests and codex need a DM role.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          world: { type: 'array', maxItems: LIMITS.world, items: itemSchema({ key: { type: 'string', pattern: KEY_PATTERN.source }, ...WORLD_PROPERTIES }, ['key']) },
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
        const world = listOf(input, 'world');
        const sections = (['journal', 'planning', 'quests', 'codex'] as const).map((section) => ({ section, items: listOf(input, section) }));
        if (world.length === 0 && sections.every(({ items }) => items.length === 0)) return fail('The plan is empty.');

        // Check everything first, with stand-in ids for the keys
        const problems: string[] = [];
        const at = (index: number) => `world[${index}]`;
        const items = parseWorldItems(world, problems, at);
        world.forEach(({ key }, index) => {
          if (key === undefined) problems.push(`${at(index)}: "key" is missing.`);
        });
        const standIns = new Map(world.flatMap(({ key }): [string, string][] => (typeof key === 'string' ? [[key, crypto.randomUUID()]] : [])));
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
        const parsers = { journal: parseJournalArgs, planning: parsePlanArgs, quests: parseQuestArgs, codex: parseCodexArgs };
        for (const { section, items } of sections) items.forEach((raw, at) => check(`${section}[${at}]`, raw, ITEM_KEYS[section], parsers[section]));
        if (problems.length) return fail(`Nothing was written. Fix these items:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);

        const report: string[] = [];
        const failed: string[] = [];
        try {
          const open = await session.open(publicId);
          const dmNeeded = world.length > 0 || sections.some(({ section, items }) => section !== 'journal' && items.length > 0);
          if (dmNeeded) requireDm(open);
          const modules = { journal: 'journal', planning: 'planning', quests: 'quests', codex: 'codex' } as const;
          for (const { section, items } of sections) if (items.length) requireModule(open, modules[section]);

          const codex = sections.flatMap(({ section, items }) => (section === 'codex' ? items : []));
          let state: Pick<WorldState, 'nodes' | 'readers'> = { nodes: [], readers: () => undefined };
          let ids = new Map<string, string>();
          if (dmNeeded) {
            const now = await loadWorldState(open);
            const plan = planWorld(items, now, Boolean(open.summary.modules.codex), IMPORTED, at);
            ids = plan.ids;
            const articles = codex.map((raw) => parseCodexArgs(resolveKeys(raw, ids).item));
            const wrong = [...plan.problems, ...(plan.problems.length ? [] : articleProblems(articles, plan.nodes, plan.readers))];
            if (wrong.length) return fail(`Nothing was written. Fix these items:\n${wrong.map((problem) => `- ${problem}`).join('\n')}`);
            budget.take(plan.writes + articles.reduce((sum, args) => sum + codexWrites(args), 0) + sections.reduce((sum, { section, items }) => sum + (section === 'codex' ? 0 : items.length), 0));
            const whole = await applyWorld(open, plan, IMPORTED, report, failed);
            // Later items name what is missing now
            if (!whole) return outcome(report, failed);
            state = plan.writes ? await loadWorldState(open) : now;
          } else budget.take(sections.reduce((sum, { items }) => sum + items.length, 0));

          const readersNow = askedReaders(open, state.readers);
          for (const { section, items } of sections) {
            for (const [at, raw] of items.entries()) {
              const where = `${section}[${at}]`;
              try {
                const { item } = resolveKeys(raw, ids);
                if (section === 'journal') report.push(`${where}: journal entry ${await writeJournalEntry(open, parseJournalArgs(item), IMPORTED)}`);
                else if (section === 'planning') report.push(`${where}: planning entry ${(await writePlanEntry(open, parsePlanArgs(item), IMPORTED)).id}`);
                else if (section === 'quests') report.push(`${where}: quest draft ${await createQuestDraft(open, state.nodes, parseQuestArgs(item), IMPORTED)}`);
                else {
                  const { id, worldId, node } = await writeCodexArticle(open, { ...state, readers: await readersNow() }, parseCodexArgs(item), IMPORTED);
                  if (node) state = { ...state, nodes: [...state.nodes.filter((other) => other.id !== node.id), node] };
                  report.push(`${where}: codex article ${id}${worldId ? ` of the world entry ${worldId}` : ''}`);
                }
              } catch (err) {
                failed.push(`${where}: ${explain(err)}`);
              }
            }
          }
        } catch (err) {
          failed.push(explain(err));
        }
        return outcome(report, failed);
      },
    },
  ];
}
