/**
 * Homebrew tools (plan 20261215_plan_claude_mcp_server.md, decided
 * 2026-12-18): DM roles let the assistant draft the campaign's own items,
 * spells, creatures and (plan
 * 20261222_plan_assistant_reading_and_book_content.md) backgrounds, feats,
 * species and languages, for example from an imported document. A draft is
 * stored for DM roles only and unlocked for nobody: unlocking it for
 * characters, showing it to players and the content wizard's finer choices
 * stay in the app. The data uses the SRD schema of its kind (homebrew_format)
 * and passes the same strict parser as every content save. Game content
 * comes from material the user provides, in own words ([LEGAL-1]); the
 * required `basis` makes the model say what the entry rests on, `source`
 * says where it comes from. Neither can be verified here.
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, InputError, objectArg, only, text } from '../input';
import { FORMAT_KINDS, formatText, referencesOf, unknownKeys } from '../homebrewFormat';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';
import { isObject, type PlainObject } from '../../../src/lib/validate';
import type { Locale } from '../../../src/i18n';
import { parseContentPayload, PAYLOAD_VERSION, SOURCE_TEXT_MAX, type EntryPayload, type EntrySource } from '../../../src/lib/campaignContent/payload';
import { saveCampaignContent } from '../../../src/lib/campaignContent/client';
import { loadCampaignLibrary, saveWithRetry, type CampaignLibrary } from '../../../src/lib/campaignContent/library';
import { fetchSrdEntry } from '../../../src/lib/srd/client';
import { campaignRef, localize, parseContentRef } from '../../../src/lib/srd/content';
import type { RulesContent } from '../../../src/lib/rules/srd521/content';
import { srdContent } from '../rulesSource';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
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

export interface HomebrewArgs {
  kind: HomebrewKind;
  language: Locale;
  name: string;
  description: string;
  /** SRD slug of the same kind whose data is the starting point */
  template: string | null;
  /** Fields of the data that replace the template's (or the whole data without one) */
  data: PlainObject;
  basis: Basis;
  source: EntrySource;
  ai?: AiStage;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseHomebrewArgs(input: PlainObject): HomebrewArgs {
  const template = input.template === undefined ? null : text(input, 'template', 120).toLowerCase();
  if (template !== null && !SLUG.test(template)) throw new InputError('"template" must be an SRD slug as srd_search shows it, e.g. "longsword".');
  const data = input.data === undefined ? {} : objectArg(input, 'data');
  if (JSON.stringify(data).length > DATA_MAX) throw new InputError(`"data" is too large (at most ${DATA_MAX} characters as JSON).`);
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
  const data = Object.fromEntries(Object.entries({ ...(isObject(template) ? template : {}), ...args.data }).filter(([, value]) => value !== null));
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
  const result = parseContentPayload(args.kind, payload);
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

export function homebrewTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'homebrew_list',
      title: 'List homebrew',
      description: 'DM roles: lists the campaign\'s own backgrounds, feats, species, languages, items, spells and creatures with their ids (for shop_create, shop_stock_add and encounter_prepare) and references (for other entries and characters), where they come from, whether they are unlocked for characters and whether they are still drafts only DM roles see.',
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
            const marks = [entry.kind, entry.handle.visibility === 'gm' ? 'DM only' : '', Object.hasOwn(unlocked, entry.id) ? 'unlocked' : '', entry.payload.ai ? `AI ${entry.payload.ai}` : '', entry.payload.source?.kind === 'book' ? `from a book${entry.payload.source.text ? `: ${entry.payload.source.text}` : ''}` : ''].filter(Boolean);
            return `- ${entry.id} [${marks.join(', ')}] ${localize(entry.payload.name, 'en')} (reference ${campaignRef(entry.handle.id, entry.handle.revision)})`;
          });
          return { text: lines.join('\n') };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'homebrew_format',
      title: 'Format of homebrew data',
      description: 'Explains the "data" of homebrew_create for one kind, with an example and every effect the character sheet can calculate (proficiencies, ability bonuses, hit points, spells, limited uses, choices and more). Read it before drafting a background, feat, species, language or spell.',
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
'DM roles: drafts one entry of the campaign\'s own content: a background, feat, species, language, item, spell or creature. It may come from the user\'s own idea or from a book they own, but only from what they provide in this conversation (a file, pasted text, values they name), never from what you remember of a book. Write every description anew: the same rules meaning in your own words and sentences, no word-for-word copy and no flavour text of the book; numbers and game terms stay as they are. When the values do not suffice for a description, leave it empty and tell the user what is missing. Take SRD content from the SRD instead of drafting it. "data" follows homebrew_format; "template" starts from an SRD entry of the same kind and "data" replaces its fields. The draft is seen only by DM roles and unlocked for nobody; the DM checks it in the content area and unlocks it there.',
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
          basis: { type: 'string', enum: [...BASES], description: 'What the entry rests on: own (the user\'s own idea), material (a text the user provided), values (only values the user named).' },
          source: { type: 'string', maxLength: SOURCE_TEXT_MAX, description: 'Where it comes from as the user says, e.g. title and page of the book. Required unless basis is own.' },
          ...AI_PROPERTY,
        },
        required: ['campaign', 'kind', 'name', 'basis'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'kind', 'language', 'name', 'description', 'template', 'data', 'basis', 'source', 'ai']);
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
          if (args.kind === 'background' || args.kind === 'feat' || args.kind === 'species') {
            const dead = deadReferences(payload.data, srd, await loadCampaignLibrary(open.summary.id, open.keys, open.identity));
            if (dead.length) return fail(`These references lead nowhere: ${dead.join(', ')}. Use slugs from srd_search or references from homebrew_list; create what is missing first.`);
          }
          await saveWithRetry(() => saveCampaignContent({ campaignId: open.summary.id, kind: args.kind, visibility: 'gm', payload, id }, open.keys, open.identity));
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
