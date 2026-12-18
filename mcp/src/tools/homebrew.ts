/**
 * Homebrew tools (plan 20261215_plan_claude_mcp_server.md, decided
 * 2026-12-18): DM roles let the assistant draft the campaign's own items,
 * spells and creatures, for example from an imported document. A draft is
 * stored for DM roles only and unlocked for nobody: unlocking it for
 * characters, showing it to players and the content wizard's finer choices
 * stay in the app. The data uses the SRD schema of its kind (as srd_entry
 * shows it) and passes the same strict parser as every content save
 * ([LEGAL-1]: only the user's own material or SRD templates).
 */
import type { Tool, ToolResult } from '../protocol';
import { AI_PROPERTY, aiArg, CAMPAIGN_PROPERTY, campaignArg, choice, InputError, objectArg, only, text } from '../input';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';
import { isObject, type PlainObject } from '../../../src/lib/validate';
import type { Locale } from '../../../src/i18n';
import { parseContentPayload, PAYLOAD_VERSION, type EntryPayload } from '../../../src/lib/campaignContent/payload';
import { saveCampaignContent } from '../../../src/lib/campaignContent/client';
import { loadCampaignLibrary, saveWithRetry } from '../../../src/lib/campaignContent/library';
import { fetchSrdEntry } from '../../../src/lib/srd/client';
import { localize } from '../../../src/lib/srd/content';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { explain, requireDm, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

export const HOMEBREW_KINDS = ['item', 'spell', 'creature'] as const;
export type HomebrewKind = (typeof HOMEBREW_KINDS)[number];

/** SRD kind whose data schema and templates a homebrew kind uses */
export const schemaKind = (kind: HomebrewKind): 'item' | 'spell' | 'monster' => (kind === 'creature' ? 'monster' : kind);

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
  ai?: AiStage;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseHomebrewArgs(input: PlainObject): HomebrewArgs {
  const template = input.template === undefined ? null : text(input, 'template', 120).toLowerCase();
  if (template !== null && !SLUG.test(template)) throw new InputError('"template" must be an SRD slug as srd_search shows it, e.g. "longsword".');
  const data = input.data === undefined ? {} : objectArg(input, 'data');
  if (JSON.stringify(data).length > DATA_MAX) throw new InputError(`"data" is too large (at most ${DATA_MAX} characters as JSON).`);
  if (!template && Object.keys(data).length === 0) throw new InputError('Give "data" in the schema of the kind (see srd_entry), or a "template" from the SRD to start from.');
  return {
    kind: choice(input, 'kind', HOMEBREW_KINDS),
    language: choice(input, 'language', ['en', 'de'] as const, 'en'),
    name: text(input, 'name', NAME_MAX),
    description: text(input, 'description', DESCRIPTION_MAX, false),
    template,
    data,
    ...(input.ai !== undefined ? { ai: aiArg(input) } : {}),
  };
}

/**
 * The draft's payload: template data with the given fields on top, checked
 * by the content parser. Throws with the parser's problems so the model can
 * correct the data.
 */
export function homebrewPayload(args: HomebrewArgs, template: unknown, lineageId: string, stage: AiStage): EntryPayload {
  if (args.template && !isObject(template)) throw new InputError('The SRD template has no data.');
  const data = { ...(isObject(template) ? template : {}), ...args.data };
  const payload: EntryPayload = {
    v: PAYLOAD_VERSION,
    lineageId,
    name: { [args.language]: args.name },
    description: { [args.language]: args.description },
    data,
    ai: args.ai ?? stage,
  };
  const result = parseContentPayload(args.kind, payload);
  if (!result.ok) {
    const shown = result.problems.slice(0, PROBLEMS_SHOWN);
    throw new InputError(`The ${args.kind} does not fit the ${schemaKind(args.kind)} schema: ${shown.join('; ')}${result.problems.length > shown.length ? ' ...' : ''}. Compare with srd_entry of a similar ${schemaKind(args.kind)}; texts inside data are objects by language, e.g. {"${args.language}": "..."}.`);
  }
  return payload;
}

export function homebrewTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'homebrew_list',
      title: 'List homebrew',
      description: 'DM roles: lists the campaign\'s own items, spells and creatures with their ids (for shop_create, shop_stock_add and encounter_prepare), whether they are unlocked for characters and whether they are still drafts only DM roles see.',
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
            const marks = [entry.kind, entry.handle.visibility === 'gm' ? 'DM only' : '', Object.hasOwn(unlocked, entry.id) ? 'unlocked' : '', entry.payload.ai ? `AI ${entry.payload.ai}` : ''].filter(Boolean);
            return `- ${entry.id} [${marks.join(', ')}] ${localize(entry.payload.name, 'en')}`;
          });
          return { text: lines.join('\n'), structured: { entries: rows.map((entry) => ({ id: entry.id, kind: entry.kind })) } };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'homebrew_create',
      title: 'Draft homebrew',
      description:
        'DM roles: drafts one of the campaign\'s own items, spells or creatures from the user\'s material. "data" uses the schema srd_entry shows for that kind (creatures: a monster stat block); "template" starts from an SRD entry of the same kind and "data" replaces its fields. The draft is seen only by DM roles and unlocked for nobody; the DM checks it in the content area and unlocks it there. Never copy items, spells or creatures from other books.',
      inputSchema: {
        type: 'object',
        properties: {
          ...CAMPAIGN_PROPERTY,
          kind: { type: 'string', enum: [...HOMEBREW_KINDS] },
          language: { type: 'string', enum: ['en', 'de'], description: 'Language of name, description and the texts in data. Default en.' },
          name: { type: 'string', maxLength: NAME_MAX },
          description: { type: 'string', maxLength: DESCRIPTION_MAX, description: 'Rules text and look, as players read it once unlocked.' },
          template: { type: 'string', description: 'SRD slug of the same kind to start from (srd_search), e.g. "longsword" for a special sword.' },
          data: { type: 'object', description: 'Rules data in the SRD schema of the kind; with a template only the fields that differ.' },
          ...AI_PROPERTY,
        },
        required: ['campaign', 'kind', 'name'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'kind', 'language', 'name', 'description', 'template', 'data', 'ai']);
        const publicId = campaignArg(input);
        const args = parseHomebrewArgs(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const template = args.template ? await fetchSrdEntry(schemaKind(args.kind), args.template).catch(() => null) : null;
          if (args.template && !template) return fail(`No SRD ${schemaKind(args.kind)} with the slug "${args.template}". Use srd_search.`);
          const id = uuidV7();
          const payload = homebrewPayload(args, template?.data, uuidV7(), 'generated');
          await saveWithRetry(() => saveCampaignContent({ campaignId: open.summary.id, kind: args.kind, visibility: 'gm', payload, id }, open.keys, open.identity));
          return { text: `Drafted ${args.kind} ${id} "${args.name}". Only DM roles see it; the DM checks it in the content area and unlocks it there.`, structured: { id, kind: args.kind } };
        } catch (err) {
          if (err instanceof InputError) return fail(err.message);
          return fail(explain(err));
        }
      },
    },
  ];
}
