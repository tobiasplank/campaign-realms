/**
 * Strict parsers for decrypted campaign content (plan sections 6.6, 7.2 and
 * 7.5). Content of a co-DM is checked exactly like characters of players:
 * a decrypted payload is untrusted until it passes these checks.
 *
 * Payload of an entry (everything except notes and the ruleset):
 *   { v: 1, lineageId, name, description, data }
 * - `lineageId`: a random UUID, or `srd:<kind>:<slug>` for variants of SRD
 *   entries (plan section 7.6). Copies keep the lineage of their source.
 * - `name`, `description`: localized text; every text of the entry carries
 *   the same languages as `name`.
 * - `data`: the same schema as the SRD table of that kind (src/lib/srd/schema.ts),
 *   so the rules engine treats homebrew like SRD content.
 *
 * Notes: { v: 1, lineageId, name, body } (plan section 7.4).
 * Ruleset manifest: { v: 1, ruleset, excluded, overrides, characterOptions }.
 *
 * Creatures use the stat block schema of SRD monsters (phase 10.2). Commoners
 * are two rows with the same lineage, the profile and the DM part
 * (CommonerData in src/lib/srd/schema.ts, phase 10.4).
 */
import { parseWikiPayload, type WikiPayload } from '../wiki/entry';
import { parseWikiFragment, type WikiFragmentPayload } from '../wiki/secrets';
import { parseWikiComment, type WikiCommentPayload } from '../wiki/comments';
import { parseEncounterPayload, type EncounterPayload } from '../encounters/prepared';
import { parseWorldNode, type WorldNodePayload } from '../world/node';
import { parseCalendar, type CalendarPayload } from '../calendar';
import { parsePlanEntry, parsePlanFolder, type PlanEntryPayload, type PlanFolderPayload } from '../planning/entry';
import { parseConditionSettings, type ConditionSettings } from '../items/conditions';
import { parseWorldSecret, type WorldSecretPayload } from '../world/secret';
import { parseQuest, parseQuestSecret, parseQuestSettings, parseQuestVeil, type QuestPayload, type QuestSecretPayload, type QuestSettingsPayload, type QuestVeilPayload } from '../quests/quest';
import { parseQuestBoard, type QuestBoardPayload } from '../quests/board';
import { parseEncounterNote, type EncounterNotePayload } from '../encounters/note';
import { parseWhereabouts, type WhereaboutsPayload } from '../world/whereabouts';
import { parseTextFragment, type TextFragmentPayload } from '../textFragments/fragment';
import { parseShop, parseShopSecret, type ShopPayload, type ShopSecretPayload } from '../shops/shop';
import { parseJournalComment, parseJournalEntry, type JournalCommentPayload, type JournalEntryPayload } from '../journal/entry';
import { parseAdvancementLedger, type AdvancementLedger } from '../campaign/advancements';
import { parseCurrencyBook, type CurrencyBook } from '../campaign/currency';
import { parseContentRef, parseLocalizedText, SRD_RULESET, type ContentKind, type LocalizedText } from '../srd/content';
import { validateContentData, validateCommonerData } from '../srd/schema';
import { parseCharacterBuild } from '../rules/srd521/parse';
import type { Json } from '../../types/supabase.generated';
import type { CampaignContentKind } from '../../types/database.types';
import { isObject } from '../validate';
import { parseImageCrop, type ImageCrop } from '../images/crop';
import { parseWikiImage, type WikiImage } from '../wiki/images';
import { readAiMark, type AiMarked } from './aiMark';
import { parseEncounterReport, type EncounterReport } from '../encounters/report';

export const PAYLOAD_VERSION = 1;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_NAME_CHARS = 200;
const MAX_DESCRIPTION_CHARS = 20_000;
const MAX_NOTE_CHARS = 100_000;
/** Upper bounds of manifest lists; far above the SRD's size of about 1000 entries */
const MAX_MANIFEST_ENTRIES = 5000;
const MAX_SCOPE_ENTRIES = 200;

/** Kinds whose entries share the SRD data schema */
export const ENTRY_KINDS = ['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item', 'language', 'creature', 'commoner'] as const satisfies readonly CampaignContentKind[];
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** SRD schema of an entry kind's `data` (creatures are stat blocks like SRD monsters); null for commoners */
const schemaKindOf = (kind: EntryKind): ContentKind | null => (kind === 'creature' ? 'monster' : kind === 'commoner' ? null : kind);

export interface EntryPayload {
  v: typeof PAYLOAD_VERSION;
  lineageId: string;
  name: LocalizedText;
  description: LocalizedText;
  data: Record<string, unknown>;
  /** The assistant drafted it (plan MCP server, homebrew drafts) */
  ai?: AiMarked['ai'];
  /** Where the content comes from; missing when nobody said */
  source?: EntrySource;
}

/**
 * Origin of campaign content (plan
 * 20261222_plan_assistant_reading_and_book_content.md, 4.4): the members' own
 * idea or taken over from a book they own. Never leaves the encrypted payload.
 */
export const SOURCE_KINDS = ['own', 'book'] as const;
export interface EntrySource {
  kind: (typeof SOURCE_KINDS)[number];
  /** Book and page, or a remark; may be empty */
  text: string;
}
export const SOURCE_TEXT_MAX = 200;

/** Parser part: `{}` when absent, null when invalid */
export function readSource(value: unknown): { source?: EntrySource } | null {
  if (value === undefined) return {};
  if (!isObject(value) || !hasExactly(value, ['kind', 'text'])) return null;
  const kind = SOURCE_KINDS.find((entry) => entry === value.kind);
  if (!kind || typeof value.text !== 'string' || value.text.length > SOURCE_TEXT_MAX) return null;
  return { source: { kind, text: value.text } };
}

export interface NotePayload {
  v: typeof PAYLOAD_VERSION;
  lineageId: string;
  /** The title (plan section 7.4: title and text are both encrypted) */
  name: LocalizedText;
  /** Markdown, rendered with RulesText (no raw HTML) */
  body: LocalizedText;
  /** Parties only: who the party is for; missing means player characters */
  cast?: PartyCast;
  /** Parties only: the picture above the party's card */
  picture?: PartyPicture;
}

/** An encrypted upload like the images of the codex, with the visible band */
export interface PartyPicture extends Omit<WikiImage, 'alt'> {
  crop?: ImageCrop;
}

export function parsePartyPicture(value: unknown): PartyPicture | null {
  if (!isObject(value) || 'alt' in value) return null;
  const { crop, ...rest } = value;
  const image = parseWikiImage(rest);
  if (!image) return null;
  const { path, key, width, height } = image;
  if (crop === undefined) return { path, key, width, height };
  const parsed = parseImageCrop(crop);
  return parsed && { path, key, width, height, crop: parsed };
}

export const PARTY_CASTS = ['pc', 'npc'] as const;
export type PartyCast = (typeof PARTY_CASTS)[number];

export interface CharacterOptionRule {
  /** 'all': every character of the campaign; otherwise selected parties and characters */
  scope: 'all' | { parties: string[]; characters: string[] };
  /** Requires DM approval of the character even when the rules check passes */
  requiresApproval?: boolean;
}

export interface RulesetManifest {
  v: typeof PAYLOAD_VERSION;
  /** Pinned SRD version (plan section 7.5) */
  ruleset: typeof SRD_RULESET;
  /** SRD entries removed from the campaign, as `srd:<kind>:<slug>` */
  excluded: string[];
  /** SRD entry (`srd:<kind>:<slug>`) -> campaign_content id of its variant */
  overrides: Record<string, string>;
  /** campaign_content id -> who may use it for characters (plan section 7.9) */
  characterOptions: Record<string, CharacterOptionRule>;
}

export type ContentPayload =
  | { kind: EntryKind; payload: EntryPayload }
  | { kind: 'note'; payload: NotePayload }
  /** Adventuring party (plan section 7.10): name and description (`body`), shaped like a note */
  | { kind: 'party'; payload: NotePayload }
  | { kind: 'ruleset'; payload: RulesetManifest }
  /** The DM's ledger of Experience Points and granted levels (src/lib/campaign/advancements.ts) */
  | { kind: 'advancements'; payload: AdvancementLedger }
  /** The campaign's currencies and coins (src/lib/campaign/currency.ts) */
  | { kind: 'currencies'; payload: CurrencyBook }
  /** A wiki entry of the codex (src/lib/wiki/entry.ts) */
  | { kind: 'wiki'; payload: WikiPayload }
  | { kind: 'wiki_fragment'; payload: WikiFragmentPayload }
  | { kind: 'wiki_comment'; payload: WikiCommentPayload }
  /** A prepared encounter (src/lib/encounters/prepared.ts) */
  | { kind: 'encounter'; payload: EncounterPayload }
  /** A party journal entry and its comments (src/lib/journal/entry.ts) */
  | { kind: 'journal'; payload: JournalEntryPayload }
  | { kind: 'journal_comment'; payload: JournalCommentPayload }
  /** An entry of the world register (src/lib/world/node.ts) */
  | { kind: 'world'; payload: WorldNodePayload }
  | { kind: 'calendar'; payload: CalendarPayload }
  | { kind: 'plan_folder'; payload: PlanFolderPayload }
  | { kind: 'plan_entry'; payload: PlanEntryPayload }
  | { kind: 'item_conditions'; payload: ConditionSettings }
  | { kind: 'quest'; payload: QuestPayload }
  | { kind: 'quest_secret'; payload: QuestSecretPayload }
  | { kind: 'shop'; payload: ShopPayload }
  | { kind: 'shop_secret'; payload: ShopSecretPayload }
  | { kind: 'quest_veil'; payload: QuestVeilPayload }
  | { kind: 'text_fragment'; payload: TextFragmentPayload }
  | { kind: 'quest_settings'; payload: QuestSettingsPayload }
  | { kind: 'world_secret'; payload: WorldSecretPayload }
  | { kind: 'encounter_report'; payload: EncounterReport }
  /** A quest board and where parties and characters are (src/lib/quests/board.ts) */
  | { kind: 'quest_board'; payload: QuestBoardPayload }
  | { kind: 'whereabouts'; payload: WhereaboutsPayload }
  | { kind: 'encounter_note'; payload: EncounterNotePayload };

export type ParseResult<T> = { ok: true; value: T } | { ok: false; problems: string[] };

type Unknown = Record<string, unknown>;

function hasExactly(record: Unknown, keys: readonly string[], optional: readonly string[] = []): boolean {
  const present = Object.keys(record);
  return keys.every((key) => Object.hasOwn(record, key)) && present.every((key) => keys.includes(key) || optional.includes(key));
}

/** A random UUID or `srd:<kind>:<slug>` */
export function isLineageId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (UUID.test(value)) return true;
  const ref = parseContentRef(value);
  return ref?.source === 'srd';
}

const isSrdKey = (value: unknown): value is string => typeof value === 'string' && parseContentRef(value)?.source === 'srd';

function text(problems: string[], path: string, value: unknown, maxChars: number, languages?: readonly string[]): LocalizedText | null {
  const parsed = parseLocalizedText(value as Json);
  if (!parsed) {
    problems.push(`${path}: not a localized text`);
    return null;
  }
  for (const [lang, entry] of Object.entries(parsed)) {
    if (entry.length > maxChars) problems.push(`${path}.${lang}: longer than ${maxChars} characters`);
  }
  if (languages) {
    const own = Object.keys(parsed).sort().join(',');
    if (own !== [...languages].sort().join(',')) problems.push(`${path}: languages differ from the name`);
  }
  return parsed;
}

function parseEntry(kind: EntryKind, value: Unknown): ParseResult<EntryPayload> {
  const problems: string[] = [];
  if (!hasExactly(value, ['v', 'lineageId', 'name', 'description', 'data'], ['ai', 'source'])) problems.push('payload: unexpected fields');
  if (!isLineageId(value.lineageId)) problems.push('lineageId: invalid');
  const mark = readAiMark(value.ai);
  if (!mark) problems.push('ai: invalid');
  const source = readSource(value.source);
  if (!source) problems.push('source: invalid');
  // A variant keeps the lineage of its SRD entry, which must be of the same kind
  const lineage = parseContentRef(value.lineageId);
  if (lineage?.source === 'srd' && lineage.kind !== schemaKindOf(kind)) problems.push('lineageId: SRD entry of another kind');
  const schemaKind = schemaKindOf(kind);
  const name = text(problems, 'name', value.name, MAX_NAME_CHARS);
  const languages = name ? Object.keys(name) : [];
  for (const lang of languages) if (!name![lang].trim()) problems.push(`name.${lang}: empty`);
  const description = text(problems, 'description', value.description, MAX_DESCRIPTION_CHARS, languages);
  if (!isObject(value.data)) problems.push('data: not an object');
  else problems.push(...(schemaKind ? validateContentData(schemaKind, value.data, languages, { emptyDescriptions: true }) : validateCommonerData(value.data, languages)));
  // Commoner class levels use the strict build parser of player characters
  if (!schemaKind && isObject(value.data) && value.data.build !== undefined && !parseCharacterBuild(value.data.build)) problems.push('data.build: invalid');
  if (problems.length > 0 || !name || !description || !mark || !source) return { ok: false, problems };
  return { ok: true, value: { v: PAYLOAD_VERSION, lineageId: value.lineageId as string, name, description, data: value.data as Unknown, ...mark, ...source } };
}

function parseNote(value: Unknown, party = false): ParseResult<NotePayload> {
  const problems: string[] = [];
  const fields = ['v', 'lineageId', 'name', 'body'];
  // Parties may name their cast and carry a picture; notes never do
  if (!hasExactly(value, fields, party ? ['cast', 'picture'] : [])) problems.push('payload: unexpected fields');
  if (typeof value.lineageId !== 'string' || !UUID.test(value.lineageId)) problems.push('lineageId: invalid');
  const cast = value.cast;
  if (cast !== undefined && !(PARTY_CASTS as readonly unknown[]).includes(cast)) problems.push('cast: invalid');
  const picture = value.picture === undefined ? null : parsePartyPicture(value.picture);
  if (value.picture !== undefined && !picture) problems.push('picture: invalid');
  const name = text(problems, 'name', value.name, MAX_NAME_CHARS);
  const body = text(problems, 'body', value.body, MAX_NOTE_CHARS, name ? Object.keys(name) : undefined);
  if (problems.length > 0 || !name || !body) return { ok: false, problems };
  return { ok: true, value: { v: PAYLOAD_VERSION, lineageId: value.lineageId as string, name, body, ...(cast === 'npc' ? { cast: 'npc' as const } : {}), ...(picture ? { picture } : {}) } };
}

function parseIdList(problems: string[], path: string, value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_SCOPE_ENTRIES || !value.every((id) => typeof id === 'string' && UUID.test(id))) {
    problems.push(`${path}: not a list of ids`);
    return [];
  }
  return [...new Set(value as string[])];
}

function parseOptionRule(problems: string[], path: string, value: unknown): CharacterOptionRule | null {
  if (!isObject(value) || !hasExactly(value, ['scope'], ['requiresApproval'])) {
    problems.push(`${path}: invalid rule`);
    return null;
  }
  if (value.requiresApproval !== undefined && typeof value.requiresApproval !== 'boolean') problems.push(`${path}.requiresApproval: not a boolean`);
  let scope: CharacterOptionRule['scope'];
  if (value.scope === 'all') scope = 'all';
  else if (isObject(value.scope) && hasExactly(value.scope, ['parties', 'characters'])) {
    scope = {
      parties: parseIdList(problems, `${path}.scope.parties`, value.scope.parties),
      characters: parseIdList(problems, `${path}.scope.characters`, value.scope.characters),
    };
  } else {
    problems.push(`${path}.scope: invalid`);
    return null;
  }
  return value.requiresApproval === undefined ? { scope } : { scope, requiresApproval: value.requiresApproval as boolean };
}

export function parseRulesetManifest(value: unknown): ParseResult<RulesetManifest> {
  const problems: string[] = [];
  if (!isObject(value) || !hasExactly(value, ['v', 'ruleset', 'excluded', 'overrides', 'characterOptions'])) {
    return { ok: false, problems: ['manifest: unexpected fields'] };
  }
  if (value.v !== PAYLOAD_VERSION) problems.push('v: unsupported');
  if (value.ruleset !== SRD_RULESET) problems.push('ruleset: unsupported');

  const excluded: string[] = [];
  if (!Array.isArray(value.excluded) || value.excluded.length > MAX_MANIFEST_ENTRIES) problems.push('excluded: not a list');
  else
    for (const key of value.excluded) {
      if (!isSrdKey(key)) problems.push(`excluded: invalid key ${String(key).slice(0, 80)}`);
      else if (!excluded.includes(key)) excluded.push(key);
    }

  const overrides: Record<string, string> = {};
  if (!isObject(value.overrides) || Object.keys(value.overrides).length > MAX_MANIFEST_ENTRIES) problems.push('overrides: not an object');
  else
    for (const [key, id] of Object.entries(value.overrides)) {
      if (!isSrdKey(key) || typeof id !== 'string' || !UUID.test(id)) problems.push(`overrides: invalid entry ${key.slice(0, 80)}`);
      else if (excluded.includes(key)) problems.push(`overrides: ${key} is also excluded`);
      else overrides[key] = id;
    }

  const characterOptions: Record<string, CharacterOptionRule> = {};
  if (!isObject(value.characterOptions) || Object.keys(value.characterOptions).length > MAX_MANIFEST_ENTRIES) {
    problems.push('characterOptions: not an object');
  } else {
    for (const [id, rule] of Object.entries(value.characterOptions)) {
      if (!UUID.test(id)) {
        problems.push(`characterOptions: invalid id ${id.slice(0, 80)}`);
        continue;
      }
      const parsed = parseOptionRule(problems, `characterOptions.${id}`, rule);
      if (parsed) characterOptions[id] = parsed;
    }
  }

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, value: { v: PAYLOAD_VERSION, ruleset: SRD_RULESET, excluded, overrides, characterOptions } };
}

/** The manifest of a campaign that has not changed anything yet */
export const emptyRulesetManifest = (): RulesetManifest => ({
  v: PAYLOAD_VERSION,
  ruleset: SRD_RULESET,
  excluded: [],
  overrides: {},
  characterOptions: {},
});

/**
 * Checks a decrypted payload against the row's plaintext kind. Unknown
 * versions, extra fields, oversized texts and invalid data are rejected.
 */
export function parseContentPayload(kind: CampaignContentKind, value: unknown): ParseResult<ContentPayload> {
  if (!isObject(value) || value.v !== PAYLOAD_VERSION) return { ok: false, problems: ['v: unsupported'] };
  if (kind === 'ruleset') {
    const result = parseRulesetManifest(value);
    return result.ok ? { ok: true, value: { kind, payload: result.value } } : result;
  }
  if (kind === 'advancements') {
    const result = parseAdvancementLedger(value);
    return result.ok ? { ok: true, value: { kind, payload: result.value } } : result;
  }
  if (kind === 'currencies') {
    const book = parseCurrencyBook(value);
    return book ? { ok: true, value: { kind, payload: book } } : { ok: false, problems: ['currencies'] };
  }
  if (kind === 'wiki') {
    const payload = parseWikiPayload(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['wiki'] };
  }
  if (kind === 'wiki_fragment') {
    const payload = parseWikiFragment(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['wiki_fragment'] };
  }
  if (kind === 'wiki_comment') {
    const payload = parseWikiComment(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['wiki_comment'] };
  }
  if (kind === 'encounter') {
    const payload = parseEncounterPayload(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['encounter'] };
  }
  if (kind === 'journal') {
    const payload = parseJournalEntry(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['journal'] };
  }
  if (kind === 'world') {
    const payload = parseWorldNode(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['world'] };
  }
  if (kind === 'calendar') {
    const payload = parseCalendar(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['calendar'] };
  }
  if (kind === 'plan_folder') {
    const payload = parsePlanFolder(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['plan_folder'] };
  }
  if (kind === 'plan_entry') {
    const payload = parsePlanEntry(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['plan_entry'] };
  }
  if (kind === 'item_conditions') {
    const payload = parseConditionSettings(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['item_conditions'] };
  }
  if (kind === 'quest') {
    const payload = parseQuest(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['quest'] };
  }
  if (kind === 'quest_secret') {
    const payload = parseQuestSecret(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['quest_secret'] };
  }
  if (kind === 'shop') {
    const payload = parseShop(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['shop'] };
  }
  if (kind === 'quest_veil') {
    const payload = parseQuestVeil(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['quest_veil'] };
  }
  if (kind === 'text_fragment') {
    const payload = parseTextFragment(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['text_fragment'] };
  }
  if (kind === 'quest_board') {
    const payload = parseQuestBoard(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['quest_board'] };
  }
  if (kind === 'whereabouts') {
    const payload = parseWhereabouts(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['whereabouts'] };
  }
  if (kind === 'encounter_note') {
    const payload = parseEncounterNote(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['encounter_note'] };
  }
  if (kind === 'encounter_report') {
    const payload = parseEncounterReport(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['encounter_report'] };
  }
  if (kind === 'world_secret') {
    const payload = parseWorldSecret(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['world_secret'] };
  }
  if (kind === 'quest_settings') {
    const payload = parseQuestSettings(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['quest_settings'] };
  }
  if (kind === 'shop_secret') {
    const payload = parseShopSecret(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['shop_secret'] };
  }
  if (kind === 'journal_comment') {
    const payload = parseJournalComment(value);
    return payload ? { ok: true, value: { kind, payload } } : { ok: false, problems: ['journal_comment'] };
  }
  if (kind === 'note' || kind === 'party') {
    const result = parseNote(value, kind === 'party');
    return result.ok ? { ok: true, value: { kind, payload: result.value } } : result;
  }
  if ((ENTRY_KINDS as readonly string[]).includes(kind)) {
    const entryKind = kind as EntryKind;
    const result = parseEntry(entryKind, value);
    return result.ok ? { ok: true, value: { kind: entryKind, payload: result.value } } : result;
  }
  return { ok: false, problems: [`${kind}: not supported yet`] };
}
