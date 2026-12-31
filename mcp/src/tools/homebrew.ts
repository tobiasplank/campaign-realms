/**
 * Homebrew tools (plan 20261215_plan_claude_mcp_server.md, decided
 * 2026-12-18): DM roles let the assistant draft the campaign's own items,
 * spells, creatures and (plan
 * 20261222_plan_assistant_reading_and_book_content.md) backgrounds, feats,
 * species, languages, classes and subclasses, for example from an imported document. A draft is
 * stored for DM roles only and unlocked for nobody: unlocking it for
 * characters, showing it to players and the content wizard's finer choices
 * stay in the app. The data uses the SRD schema of its kind (homebrew_format)
 * and passes the same strict parser as every content save. Game content
 * comes from material the user provides, in own words ([LEGAL-1]); the
 * required `basis` makes the model say what the entry rests on, `source`
 * says where it comes from. Neither can be verified here.
 *
 * `homebrew_read` and `homebrew_update` (plan
 * 20261222_plan_assistant_gaps.md, step 3) show an entry whole and change
 * it: visibility and unlocks stay as they are, and the first call only shows
 * old and new values, because a change of an unlocked entry counts at once
 * for every character that uses it.
 */
import { createHash } from 'node:crypto';
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, InputError, objectArg, only, optionalId, text } from '../input';
import { FEATURE_LISTS, FORMAT_KINDS, formatText, hasEffects, referencesOf, unknownKeys, withFeatureRows } from '../homebrewFormat';
import { nextAiStage, type AiStage } from '../../../src/lib/campaignContent/aiMark';
import { contentDependencies } from '../../../src/lib/campaignContent/characterContent';
import { isObject, type PlainObject } from '../../../src/lib/validate';
import type { Locale } from '../../../src/i18n';
import { SOURCE_TEXT_MAX, type EntryPayload, type EntrySource } from '../../../src/lib/campaignContent/payload';
import { isOwnDisabled } from '../../../src/lib/campaignContent/resolve';
import { parseContentPayload, PAYLOAD_VERSION } from '../../../src/lib/campaignContent/registry';
import { saveCampaignContent } from '../../../src/lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../../src/lib/campaignContent/kinds';
import { loadCampaignLibrary, saveWithRetry, type CampaignLibrary } from '../../../src/lib/campaignContent/library';
import { fetchSrdEntry } from '../../../src/lib/srd/client';
import { campaignRef, localize, parseContentRef } from '../../../src/lib/srd/content';
import type { RulesContent } from '../../../src/lib/rules/srd521/content';
import { srdContent } from '../rulesSource';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { framed } from '../limits';
import { explain, requireDm, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

export const HOMEBREW_KINDS = FORMAT_KINDS;
export type HomebrewKind = (typeof HOMEBREW_KINDS)[number];
type SchemaKind = Exclude<HomebrewKind, 'creature'> | 'monster';

/** What an entry rests on: the user's own idea, a text they provided, or only values they named */
export const BASES = ['own', 'material', 'values'] as const;
export type Basis = (typeof BASES)[number];

/** SRD kind whose data schema and templates a homebrew kind uses */
export const schemaKind = (kind: HomebrewKind): SchemaKind => (kind === 'creature' ? 'monster' : kind);

const NAME_MAX = 200;
const DESCRIPTION_MAX = 20_000;
/** Largest `data` a call may send (JSON characters) */
export const DATA_MAX = 40_000;
const PROBLEMS_SHOWN = 20;
const ADD_FEATURES = { type: 'array', items: { type: 'object' }, description: 'Single traits (species), benefits (feat) or features (class, subclass) to add without repeating the others, each with key, level, name, description and optionally grants (see homebrew_format). One whose key exists is replaced.' } as const;

export interface HomebrewArgs {
  kind: HomebrewKind;
  language: Locale;
  name: string;
  description: string;
  /** SRD slug of the same kind whose data is the starting point */
  template: string | null;
  /** Fields of the data that replace the template's (or the whole data without one) */
  data: PlainObject;
  /** Traits, benefits or features to add, or to replace where the key exists */
  addFeatures: PlainObject[];
  basis: Basis;
  source: EntrySource;
  ai?: AiStage;
}

/** `addFeatures` of a call: a list of features with their keys */
function featuresArg(input: PlainObject): PlainObject[] {
  const added = input.addFeatures;
  if (added === undefined) return [];
  if (!Array.isArray(added) || added.length === 0 || !added.every((feature): feature is PlainObject => isObject(feature) && typeof feature.key === 'string')) throw new InputError('"addFeatures" must be a list of features, each with "key", "level" and "name".');
  if (new Set(added.map((feature) => feature.key)).size !== added.length) throw new InputError('"addFeatures" names a key twice.');
  return added;
}

/** The data with single traits, benefits or features added, or replaced where the key exists */
function withFeatures(kind: HomebrewKind, data: PlainObject, added: readonly PlainObject[]): PlainObject {
  if (added.length === 0) return data;
  const list = hasEffects(kind) ? FEATURE_LISTS[kind] : null;
  if (!list) throw new InputError('"addFeatures" is for the traits of a species, the benefits of a feat and the features of a class or subclass.');
  const current: unknown[] = Array.isArray(data[list]) ? data[list] : [];
  const keyOf = (feature: unknown) => (isObject(feature) ? feature.key : undefined);
  return { ...data, [list]: [...current.map((feature) => added.find((entry) => entry.key === keyOf(feature)) ?? feature), ...added.filter((entry) => !current.some((feature) => keyOf(feature) === entry.key))] };
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseHomebrewArgs(input: PlainObject): HomebrewArgs {
  const template = input.template === undefined ? null : text(input, 'template', 120).toLowerCase();
  if (template !== null && !SLUG.test(template)) throw new InputError('"template" must be an SRD slug as srd_search shows it, e.g. "longsword".');
  const data = input.data === undefined ? {} : objectArg(input, 'data');
  if (JSON.stringify(data).length > DATA_MAX) throw new InputError(`"data" is too large (at most ${DATA_MAX} characters as JSON).`);
  const addFeatures = featuresArg(input);
  if (JSON.stringify(addFeatures).length > DATA_MAX) throw new InputError(`"addFeatures" is too large (at most ${DATA_MAX} characters as JSON).`);
  if (!template && Object.keys(data).length === 0) throw new InputError('Give "data" in the schema of the kind (see homebrew_format), or a "template" from the SRD to start from.');
  const basis = choice(input, 'basis', BASES);
  const origin = text(input, 'source', SOURCE_TEXT_MAX, false);
  if (basis !== 'own' && !origin) throw new InputError('Name the "source" the user gave, e.g. the title of the book and the page. Ask the user when it is not known.');
  return {
    kind: choice(input, 'kind', HOMEBREW_KINDS),
    language: choice(input, 'language', ['en', 'de'] as const, 'en'),
    name: text(input, 'name', NAME_MAX),
    description: text(input, 'description', DESCRIPTION_MAX, false),
    template,
    data,
    addFeatures,
    basis,
    source: { kind: basis === 'own' ? 'own' : 'book', text: origin },
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
}

/**
 * The draft's payload: template data with the given fields on top (null takes
 * a field of the template away), checked by the content parser. Throws with the parser's problems so the model can
 * correct the data.
 */
export function homebrewPayload(args: HomebrewArgs, template: unknown, lineageId: string, stage: AiStage): EntryPayload {
  if (args.template && !isObject(template)) throw new InputError('The SRD template has no data.');
  const merged = Object.fromEntries(Object.entries(withFeatures(args.kind, { ...(isObject(template) ? template : {}), ...args.data }, args.addFeatures)).filter(([, value]) => value !== null));
  const data = args.kind === 'class' ? withFeatureRows(merged) : merged;
  const unknown = unknownKeys(args.kind, data);
  if (unknown.length) throw new InputError(`Unknown fields in the data of a ${args.kind}: ${unknown.slice(0, PROBLEMS_SHOWN).join(', ')}. See homebrew_format.`);
  const payload: EntryPayload = {
    v: PAYLOAD_VERSION,
    lineageId,
    name: { [args.language]: args.name },
    description: { [args.language]: args.description },
    data,
    ai: args.ai ?? stage,
    source: args.source,
  };
  const result = parseContentPayload(LIBRARY_CONTENT, args.kind, payload);
  if (!result.ok) {
    const shown = result.problems.slice(0, PROBLEMS_SHOWN);
    throw new InputError(`The ${args.kind} does not fit the ${schemaKind(args.kind)} schema: ${shown.join('; ')}${result.problems.length > shown.length ? ' ...' : ''}. See homebrew_format and srd_entry of a similar ${schemaKind(args.kind)}; texts inside data are objects by language, e.g. {"${args.language}": "..."}.`);
  }
  return payload;
}

/** References of the data that lead nowhere: neither an SRD entry nor content of this campaign */
export function deadReferences(data: unknown, srd: Pick<RulesContent, 'get' | 'resolve'>, library: Pick<CampaignLibrary, 'entries'>): string[] {
  return referencesOf(data)
    .filter(({ kind, ref }) => {
      const parsed = parseContentRef(ref);
      if (parsed?.source === 'campaign') return !library.entries.some((entry) => entry.id === parsed.contentId && entry.kind === kind);
      return !srd.get(kind, srd.resolve(kind, ref));
    })
    .map(({ kind, ref }) => `${kind} "${ref}"`);
}

export interface HomebrewChange {
  /** Language of the texts; null: the entry's own when it has only one */
  language: Locale | null;
  name: string | null;
  description: string | null;
  /** Fields that replace the stored ones, null takes a field away */
  data: PlainObject;
  /** Options of species traits to add, or to replace where the key exists */
  addOptions: Record<string, PlainObject[]>;
  /** Traits, benefits or features to add, or to replace where the key exists */
  addFeatures: PlainObject[];
  source: EntrySource | null;
  ai?: AiStage;
}

export function parseHomebrewChange(input: PlainObject): HomebrewChange {
  const data = input.data === undefined ? {} : objectArg(input, 'data');
  const added = input.addOptions === undefined ? {} : objectArg(input, 'addOptions');
  const addFeatures = featuresArg(input);
  if (JSON.stringify([data, added, addFeatures]).length > DATA_MAX) throw new InputError(`"data" is too large (at most ${DATA_MAX} characters as JSON).`);
  const addOptions: Record<string, PlainObject[]> = {};
  for (const [trait, options] of Object.entries(added)) {
    if (!Array.isArray(options) || options.length === 0 || !options.every((option): option is PlainObject => isObject(option) && typeof option.key === 'string')) throw new InputError(`"addOptions.${trait}" must be a list of options, each with "key" and "name".`);
    addOptions[trait] = options;
  }
  if (Object.keys(addOptions).length > 0 && data.options !== undefined) throw new InputError('Give either "data.options" (all options anew) or "addOptions" (only the new ones).');
  const basis = input.basis === undefined ? null : choice(input, 'basis', BASES);
  const origin = text(input, 'source', SOURCE_TEXT_MAX, false);
  if (basis === null && input.source !== undefined) throw new InputError('Give "basis" together with "source".');
  if (basis !== null && basis !== 'own' && !origin) throw new InputError('Name the "source" the user gave, e.g. the title of the book and the page.');
  const change: HomebrewChange = {
    language: input.language === undefined ? null : choice(input, 'language', ['en', 'de'] as const),
    name: input.name === undefined ? null : text(input, 'name', NAME_MAX),
    description: input.description === undefined ? null : text(input, 'description', DESCRIPTION_MAX, false),
    data,
    addOptions,
    addFeatures,
    source: basis === null ? null : { kind: basis === 'own' ? 'own' : 'book', text: origin },
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
  if (change.name === null && change.description === null && change.source === null && Object.keys(data).length + Object.keys(addOptions).length + addFeatures.length === 0) throw new InputError('Name what changes: "name", "description", "data", "addFeatures", "addOptions" or "basis" with "source".');
  return change;
}

/** The entry with the change applied, checked by the content parser */
export function changedPayload(kind: HomebrewKind, stored: EntryPayload, change: HomebrewChange): EntryPayload {
  const languages = Object.keys(stored.name);
  const language = change.language ?? (languages.length === 1 ? languages[0] : null);
  if (!language && (change.name !== null || change.description !== null)) throw new InputError(`This entry has texts in ${languages.join(' and ')}. Say with "language" which one changes.`);
  const merged: PlainObject = { ...stored.data, ...change.data };
  if (Object.keys(change.addOptions).length > 0) {
    if (kind !== 'species') throw new InputError('"addOptions" is only for species (lineages, ancestries).');
    const options: PlainObject = isObject(merged.options) ? { ...merged.options } : {};
    for (const [trait, added] of Object.entries(change.addOptions)) {
      const current = Array.isArray(options[trait]) ? (options[trait] as unknown[]) : [];
      const traits = Array.isArray(merged.traits) ? merged.traits.flatMap((entry: unknown) => (isObject(entry) && typeof entry.key === 'string' ? [entry.key] : [])) : [];
      if (!traits.includes(trait)) throw new InputError(`The species has no trait "${trait}". It has: ${traits.join(', ')}.`);
      const keys = added.map((option) => option.key);
      options[trait] = [...current.map((option) => added.find((entry) => isObject(option) && entry.key === option.key) ?? option), ...added.filter((entry) => !current.some((option) => isObject(option) && option.key === entry.key))];
      if (new Set(keys).size !== keys.length) throw new InputError(`"addOptions.${trait}" names a key twice.`);
    }
    merged.options = options;
  }
  const plain = Object.fromEntries(Object.entries(withFeatures(kind, merged, change.addFeatures)).filter(([, value]) => value !== null));
  const data = kind === 'class' ? withFeatureRows(plain) : plain;
  const unknown = unknownKeys(kind, data);
  if (unknown.length) throw new InputError(`Unknown fields in the data of a ${kind}: ${unknown.slice(0, PROBLEMS_SHOWN).join(', ')}. See homebrew_format.`);
  const payload: EntryPayload = {
    ...stored,
    ...(change.name !== null && language ? { name: { ...stored.name, [language]: change.name } } : {}),
    ...(change.description !== null && language ? { description: { ...stored.description, [language]: change.description } } : {}),
    data,
    ai: nextAiStage(stored, change.ai ?? 'assisted'),
    ...(change.source ? { source: change.source } : {}),
  };
  const result = parseContentPayload(LIBRARY_CONTENT, kind, payload);
  if (!result.ok) throw new InputError(`Nothing was written. With this change the ${kind} does not fit its schema: ${result.problems.slice(0, PROBLEMS_SHOWN).join('; ')}. See homebrew_format; "data" replaces whole fields, so give a list or map completely (homebrew_read shows it).`);
  return payload;
}

const sourceText = (source: EntrySource | undefined): string => (!source ? 'not named' : source.kind === 'own' ? `own idea${source.text ? ` (${source.text})` : ''}` : `from a book or the user's material: ${source.text}`);
const shownValue = (value: unknown): string => (value === undefined ? '(none)' : typeof value === 'string' ? value || '(empty)' : JSON.stringify(value));

type Row = [label: string, before: unknown, after: unknown];
const differs = ([, before, after]: Row): boolean => JSON.stringify(before) !== JSON.stringify(after);

/** The entries of a list by their key, or null when it is no such list */
function byKey(value: unknown): PlainObject | null {
  if (!Array.isArray(value)) return null;
  const pairs = value.flatMap((item): [string, unknown][] => (isObject(item) && typeof item.key === 'string' ? [[item.key, item]] : []));
  return pairs.length === value.length ? Object.fromEntries(pairs) : null;
}

/** Only the traits and options that differ, so one new lineage does not show the whole list twice */
function narrowed(row: Row): Row[] {
  const [label, before, after] = row;
  const old = byKey(before);
  const now = byKey(after);
  const parts: Row[] = old && now ? [...new Set([...Object.keys(old), ...Object.keys(now)])].map((key): Row => [`${label}.${key}`, old[key], now[key]]).filter(differs) : [];
  return parts.length > 0 ? parts : [row];
}

/** Old and new values, one block per field that differs */
export function changeLines(stored: EntryPayload, next: EntryPayload): string[] {
  const rows: Row[] = [];
  for (const field of ['name', 'description'] as const) {
    for (const language of new Set([...Object.keys(stored[field]), ...Object.keys(next[field])])) rows.push([`${field} (${language})`, (stored[field] as PlainObject)[language], (next[field] as PlainObject)[language]]);
  }
  rows.push(['source', sourceText(stored.source), sourceText(next.source)]);
  for (const key of new Set([...Object.keys(stored.data), ...Object.keys(next.data)])) {
    const before = stored.data[key];
    const after = next.data[key];
    // The options of a species are lists by trait
    if (key === 'options' && isObject(before) && isObject(after)) for (const trait of new Set([...Object.keys(before), ...Object.keys(after)])) rows.push([`data.options.${trait}`, before[trait], after[trait]]);
    else rows.push([`data.${key}`, before, after]);
  }
  return rows.filter(differs).flatMap(narrowed).flatMap(([label, before, after]) => [`- ${label}`, `  before: ${shownValue(before)}`, `  after: ${shownValue(after)}`]);
}

type LibraryEntry = CampaignLibrary['entries'][number];

/** The SRD entry this one stands in for in the campaign, e.g. "srd:species:elf" */
const variantOf = (library: CampaignLibrary, id: string): string | null => Object.entries(library.ruleset.manifest.overrides).find(([, value]) => value === id)?.[0] ?? null;

/** The reference other entries and characters use */
const referenceOf = (library: CampaignLibrary, entry: LibraryEntry): string => variantOf(library, entry.id) ?? campaignRef(entry.handle.id, entry.handle.revision);

/** Who sees or uses the entry now */
function standing(library: CampaignLibrary, entry: LibraryEntry): string {
  if (isOwnDisabled(library.ruleset.manifest, entry.id)) return 'disabled in this campaign: offered nowhere, characters that have it keep it; a DM enables it in the content area';
  const variant = variantOf(library, entry.id);
  if (variant) return `variant that stands in for ${variant} for every character of the campaign`;
  if (Object.hasOwn(library.ruleset.manifest.characterOptions, entry.id)) return 'unlocked for characters';
  return entry.handle.visibility === 'gm' ? 'DM only, unlocked for nobody' : 'visible to players, unlocked for nobody';
}

function findEntry(library: CampaignLibrary, id: string): LibraryEntry & { kind: HomebrewKind } {
  const wanted = library.ruleset.manifest.overrides[id] ?? id;
  const entry = library.entries.find((candidate) => candidate.id === wanted);
  if (!entry) throw new InputError('No homebrew with this id; homebrew_list shows the ids. SRD entries are read with srd_entry. To change one for this campaign, a DM first creates its variant in the content area ("Create variant").');
  const kind = HOMEBREW_KINDS.find((candidate) => candidate === entry.kind);
  if (!kind) throw new InputError(`The assistant does not read or change content of the kind "${entry.kind}"; that stays in the content area of the app.`);
  return { ...entry, kind };
}

/** An id, a reference of the campaign, or the SRD reference a variant stands in for */
const idOf = (input: PlainObject): string => {
  const ref = typeof input.id === 'string' ? parseContentRef(input.id.trim()) : null;
  if (ref) return ref.source === 'campaign' ? ref.contentId : `srd:${ref.kind}:${ref.slug}`;
  const id = optionalId(input, 'id');
  if (!id) throw new InputError('"id" must be an id or reference from homebrew_list.');
  return id;
};

export function homebrewTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'homebrew_list',
      title: 'List homebrew',
      description: 'DM roles: lists the campaign\'s own backgrounds, feats, species, classes, subclasses, languages, items, spells and creatures with their ids (for shop_create, shop_stock_add and encounter_prepare) and references (for other entries and characters), where they come from, which SRD entry a variant stands in for, whether they are unlocked for characters, whether the campaign disabled them (offered nowhere, so leave them out of new things) and whether they are still drafts only DM roles see.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, kind: { type: 'string', enum: [...HOMEBREW_KINDS] } }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'kind']);
        const publicId = campaignArg(input);
        const kind = input.kind === undefined ? null : choice(input, 'kind', HOMEBREW_KINDS);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const library = await loadCampaignLibrary(open.summary.id, open.keys, open.identity);
          const unlocked = library.ruleset.manifest.characterOptions;
          const rows = library.entries.filter((entry) => (kind ? entry.kind === kind : (HOMEBREW_KINDS as readonly string[]).includes(entry.kind)));
          if (!rows.length) return { text: 'No homebrew of this kind yet.' };
          const lines = rows.map((entry) => {
            const marks = [entry.kind, isOwnDisabled(library.ruleset.manifest, entry.id) ? 'disabled' : '', entry.handle.visibility === 'gm' ? 'DM only' : '', Object.hasOwn(unlocked, entry.id) ? 'unlocked' : '', variantOf(library, entry.id) ? `variant of ${variantOf(library, entry.id)}` : '', entry.payload.ai ? `AI ${entry.payload.ai}` : '', entry.payload.source?.kind === 'book' ? `from a book${entry.payload.source.text ? `: ${entry.payload.source.text}` : ''}` : ''].filter(Boolean);
            return `- ${entry.id} [${marks.join(', ')}] ${localize(entry.payload.name, 'en')} (reference ${referenceOf(library, entry)}, version ${entry.handle.revision})`;
          });
          return { text: lines.join('\n') };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'homebrew_read',
      title: 'Read homebrew',
      description: 'DM roles: shows one entry of the campaign\'s own content whole: names, description, source, version, who may use it and its complete data as JSON in the form homebrew_update takes. Read it before changing an entry.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY, id: { type: 'string', description: 'Id or reference from homebrew_list.' } }, required: ['campaign', 'id'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign', 'id']);
        const publicId = campaignArg(input);
        const id = idOf(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const library = await loadCampaignLibrary(open.summary.id, open.keys, open.identity);
          const entry = findEntry(library, id);
          const { payload } = entry;
          const texts = (field: 'name' | 'description') => Object.entries(payload[field]).map(([language, value]) => `- ${field} (${language}): ${value || '(empty)'}`);
          return {
            text: `${entry.kind} ${entry.id}\nReference: ${referenceOf(library, entry)}\nVersion: ${entry.handle.revision}\nUse: ${standing(library, entry)}\n${framed([...texts('name'), ...texts('description'), `- source: ${sourceText(payload.source)}`, ...(payload.ai ? [`- AI mark: ${payload.ai}`] : []), '', 'Data:', JSON.stringify(payload.data)].join('\n'))}`,
          };
        } catch (err) {
          return fail(err instanceof InputError ? err.message : explain(err));
        }
      },
    },
    {
      name: 'homebrew_update',
      title: 'Change homebrew',
      description:
        'DM roles: changes one existing entry of the campaign\'s own content (background, feat, species, class, subclass, language, item, spell, creature), including variants of SRD entries. Read it first with homebrew_read. "data" replaces whole fields of the data and leaves the others (give a list completely, null takes a field away); "addFeatures" adds or replaces single traits, benefits or features and "addOptions" single lineages or ancestries of a species, without repeating the others. Who sees it and who may use it stays as it is, characters keep their reference. The first call writes nothing: it answers with old and new values and a code. Show the user these values; after they agreed, call again with the same arguments and "confirm" set to the code. A change of unlocked content counts at once for every character that uses it. To change an SRD entry for the campaign (such as a lineage for the SRD Elf), a DM first creates its variant once in the content area ("Create variant"); after that it appears in homebrew_list and is changed here, and characters keep the SRD reference. The same rules for texts from books as in homebrew_create apply.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          id: { type: 'string', description: 'Id or reference from homebrew_list.' },
          language: { type: 'string', enum: ['en', 'de'], description: 'Language of name and description. Needed only when the entry has texts in several languages or gets a new one.' },
          name: { type: 'string', maxLength: NAME_MAX },
          description: { type: 'string', maxLength: DESCRIPTION_MAX, description: 'The whole new rules text, in your own words.' },
          data: { type: 'object', description: 'Fields of the data that change, each complete, see homebrew_format.' },
          addFeatures: ADD_FEATURES,
          addOptions: { type: 'object', description: 'Species only: new options by trait key, e.g. {"elven-lineage": [{"key": "river-elf", "name": {"en": "River Elf"}, "spells": [{"level": 1, "spell": "misty-step", "free": 1, "recharge": "short"}]}]}. An option whose key exists is replaced.', additionalProperties: { type: 'array', items: { type: 'object' } } },
          basis: { type: 'string', enum: [...BASES], description: 'Only to correct where the entry comes from.' },
          source: { type: 'string', maxLength: SOURCE_TEXT_MAX, description: 'With "basis": title and page as the user says.' },
          ...AI_PROPERTY,
          confirm: { type: 'string', description: 'The code of the first answer, after the user agreed.' },
        },
        required: ['campaign', 'id'],
        additionalProperties: false,
      },
      writes: (input) => (input.confirm === undefined ? 0 : 1),
      async call(input) {
        only(input, ['campaign', 'id', 'language', 'name', 'description', 'data', 'addFeatures', 'addOptions', 'basis', 'source', 'ai', 'confirm'], { visibility: 'who sees it changes in the content area.', unlock: 'a DM unlocks it in the content area.' });
        const publicId = campaignArg(input);
        const id = idOf(input);
        const confirm = text(input, 'confirm', 20, false);
        const change = parseHomebrewChange(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const library = await loadCampaignLibrary(open.summary.id, open.keys, open.identity);
          const entry = findEntry(library, id);
          const payload = changedPayload(entry.kind, entry.payload, change);
          const lines = changeLines(entry.payload, payload);
          if (lines.length === 0) return { text: 'Nothing to change: the entry already has these values.' };
          if (hasEffects(entry.kind)) {
            const dead = deadReferences(payload.data, await srdContent(), library);
            if (dead.length) return fail(`Nothing was written. These references lead nowhere: ${dead.join(', ')}. Use slugs from srd_search or references from homebrew_list; create what is missing first.`);
          }
          const code = createHash('sha256').update(JSON.stringify([entry.id, entry.handle.revision, payload])).digest('hex').slice(0, 10);
          const unlocks = library.ruleset.manifest.characterOptions;
          const used = variantOf(library, entry.id) !== null || Object.hasOwn(unlocks, entry.id);
          const locked = used ? contentDependencies({ kind: entry.kind, payload }).flatMap((needed) => library.entries.filter((candidate) => candidate.id === needed && !Object.hasOwn(unlocks, needed))) : [];
          const notes = [
            `Use: ${standing(library, entry)}.${used ? ' The change counts at once for every character that uses it.' : ''}`,
            ...(locked.length ? [`It needs campaign content that is not unlocked yet: ${locked.map((candidate) => localize(candidate.payload.name, 'en')).join(', ')}. A DM unlocks it in the content area.`] : []),
          ].join('\n');
          const values = framed([`# ${localize(entry.payload.name, 'en')} (${entry.kind})`, ...lines].join('\n'));
          if (!confirm) return { text: `${values}\n${notes}\n\nNothing was written yet. Show the user these values. When they agree, call homebrew_update again with the same arguments and "confirm": "${code}".` };
          if (confirm !== code) return fail(`Nothing was written: the code does not fit these arguments, or the entry changed since. The values now:\n${values}\n\nShow them to the user again; the new code is "${code}".`);
          const handle = await saveWithRetry(() => saveCampaignContent(LIBRARY_CONTENT, { campaignId: open.summary.id, kind: entry.kind, visibility: entry.handle.visibility, payload, previous: entry.handle }, open.keys, open.identity));
          return { text: `Changed ${entry.kind} ${entry.id}, now version ${handle.revision} (reference ${variantOf(library, entry.id) ?? campaignRef(handle.id, handle.revision)}). ${notes}` };
        } catch (err) {
          return fail(err instanceof InputError ? err.message : explain(err));
        }
      },
    },
    {
      name: 'homebrew_format',
      title: 'Format of homebrew data',
      description: 'Explains the "data" of homebrew_create and homebrew_update for one kind, with an example and every effect the character sheet can calculate (proficiencies, ability bonuses, hit points, spells, limited uses, actions for the sheet and the fight, choices and more). Read it before drafting a background, feat, species, class, subclass, language or spell.',
      inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: [...HOMEBREW_KINDS] } }, required: ['kind'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['kind']);
        return { text: formatText(choice(input, 'kind', HOMEBREW_KINDS)) };
      },
    },
    {
      name: 'homebrew_create',
      title: 'Draft homebrew',
      description:
'DM roles: drafts one entry of the campaign\'s own content: a background, feat, species, class, subclass, language, item, spell or creature. It may come from the user\'s own idea or from a book they own, but only from what they provide in this conversation (a file, pasted text, values they name), never from what you remember of a book. Write every description anew: the same rules meaning in your own words and sentences, no word-for-word copy and no flavour text of the book; numbers and game terms stay as they are. When the values do not suffice for a description, leave it empty and tell the user what is missing. Take SRD content from the SRD instead of drafting it. "data" follows homebrew_format; "template" starts from an SRD entry of the same kind and "data" replaces its fields. The draft is seen only by DM roles and unlocked for nobody; the DM checks it in the content area and unlocks it there. To change an entry that exists use homebrew_update instead of drafting it again.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          kind: { type: 'string', enum: [...HOMEBREW_KINDS] },
          language: { type: 'string', enum: ['en', 'de'], description: 'Language of name, description and the texts in data. Default en.' },
          name: { type: 'string', maxLength: NAME_MAX },
          description: { type: 'string', maxLength: DESCRIPTION_MAX, description: 'Rules text as players read it once unlocked, in your own words. Leave it out when the values do not suffice.' },
          template: { type: 'string', description: 'SRD slug of the same kind to start from (srd_search), e.g. "longsword" for a special sword.' },
          data: { type: 'object', description: 'Rules data in the SRD schema of the kind; with a template only the fields that differ, null takes a field away.' },
          addFeatures: ADD_FEATURES,
          basis: { type: 'string', enum: [...BASES], description: 'What the entry rests on: own (the user\'s own idea), material (a text the user provided), values (only values the user named).' },
          source: { type: 'string', maxLength: SOURCE_TEXT_MAX, description: 'Where it comes from as the user says, e.g. title and page of the book. Required unless basis is own.' },
          ...AI_PROPERTY,
        },
        required: ['campaign', 'kind', 'name', 'basis'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'kind', 'language', 'name', 'description', 'template', 'data', 'addFeatures', 'basis', 'source', 'ai']);
        const publicId = campaignArg(input);
        const args = parseHomebrewArgs(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const template = args.template ? await fetchSrdEntry(schemaKind(args.kind), args.template).catch(() => null) : null;
          if (args.template && !template) return fail(`No SRD ${schemaKind(args.kind)} with the slug "${args.template}". Use srd_search.`);
          const id = uuidV7();
          const srd = await srdContent();
          // SRD feats keep their category outside the data
          const category = args.kind === 'feat' && args.template ? srd.get('feat', srd.resolve('feat', args.template))?.category : undefined;
          const payload = homebrewPayload(args, template && category ? { ...template.data, category } : template?.data, uuidV7(), 'generated');
          if (hasEffects(args.kind)) {
            const dead = deadReferences(payload.data, srd, await loadCampaignLibrary(open.summary.id, open.keys, open.identity));
            if (dead.length) return fail(`These references lead nowhere: ${dead.join(', ')}. Use slugs from srd_search or references from homebrew_list; create what is missing first.`);
          }
          await saveWithRetry(() => saveCampaignContent(LIBRARY_CONTENT, { campaignId: open.summary.id, kind: args.kind, visibility: 'gm', payload, id }, open.keys, open.identity));
          const empty = args.description ? '' : ' It has no description yet; tell the user what is missing for one.';
          return { text: `Drafted ${args.kind} ${id} "${args.name}" (reference ${campaignRef(id, 1)}).${empty} Only DM roles see it; the DM checks it in the content area and unlocks it there, together with the campaign content it needs.` };
        } catch (err) {
          if (err instanceof InputError) return fail(err.message);
          return fail(explain(err));
        }
      },
    },
  ];
}
