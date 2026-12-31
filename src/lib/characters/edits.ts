/**
 * What a DM role changes on a player's character with the player's own edit
 * button (documentation/20261228_plan_edit_for_player_and_approvals.md,
 * section 1): only the changed parts, each with a hash of what it stood for.
 * The owner's browser takes a part over when the character still holds that
 * state, and asks only where the owner changed the same part since.
 *
 * The hashes only find changes of the owner. That the author could open the
 * character is shown by `proof`: a code over the whole edit under the keys of
 * the sections it touches, which only the owner and those the owner shares
 * them with hold. Everything here is pure; encryption and storage are in
 * editStore.ts.
 */
import { base64ToBytes, bytesToBase64, utf8ToBytes } from '../crypto/encoding';
import { speciesPortraits } from '../art';
import {
  isEmptyProfile,
  parseCharacterCard,
  parseCharacterProfile,
  parseCharacterSheet,
  parseCharacterStory,
  parseNotes,
  SECTION_VERSION,
  STORY_FIELDS,
  type CharacterCardSection,
  type CharacterProfile,
  type CharacterSheetSection,
  type CharacterStorySection,
  type StoryField,
} from '../rules/srd521/parse';
import type { CharacterBuild } from '../rules/srd521/types';
import type { CharacterReferences } from '../rules/srd521/references';
import { BASE64, isObject, objectWith } from '../validate';

export const EDIT_VERSION = 1;

/** The sections an edit can touch; `story` is null when there is none or the DM roles may not read it */
export interface EditableSections {
  card: CharacterCardSection;
  sheet: CharacterSheetSection;
  story: CharacterStorySection | null;
}

/** A new value and the hash of the one it replaces */
export interface Changed<T> {
  base: string;
  value: T;
}

export interface EditedBuild {
  build: CharacterBuild;
  references?: CharacterReferences;
  /** What the card says about class, species and level */
  classLabel: string;
  speciesLabel: string;
}

export interface CharacterEdit {
  v: typeof EDIT_VERSION;
  build?: Changed<EditedBuild>;
  notes?: Changed<string>;
  name?: Changed<string>;
  /** Null: the profile was emptied */
  profile?: Changed<CharacterProfile | null>;
  story?: Partial<Record<StoryField, Changed<string>>>;
}

/** An edit as it is stored */
export interface ProvenEdit {
  edit: CharacterEdit;
  /** See `proveEdit` */
  proof: string;
}

/** The section keys an edit is proven with; `story` null when its author can't read the story */
export interface EditKeys {
  sheet: Uint8Array;
  story: Uint8Array | null;
}

export type EditPart = 'build' | 'notes' | 'name' | 'profile' | StoryField;
export const EDIT_PARTS: readonly EditPart[] = ['build', 'notes', 'name', 'profile', ...STORY_FIELDS];

/** The owner's answer about parts both sides changed: what they didn't take over stays their own, so nothing taken means everything stays */
export const decideParts = (parts: readonly EditPart[], taken: ReadonlySet<EditPart> = new Set()): { parts: readonly EditPart[]; keep: EditPart[] } => ({ parts, keep: parts.filter((part) => !taken.has(part)) });

const isStoryField = (part: EditPart): part is StoryField => (STORY_FIELDS as readonly string[]).includes(part);

/** JSON with sorted keys and without undefined values: the same value always reads the same */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (!isObject(value)) return JSON.stringify(value) ?? 'null';
  const entries = Object.entries(value).filter(([, entry]) => entry !== undefined);
  return `{${entries
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
    .join(',')}}`;
}

/** The part as the character holds it; undefined when it can't be read */
function partOf(sections: EditableSections, part: EditPart): unknown {
  if (part === 'build') return sections.sheet.build;
  if (part === 'notes') return sections.sheet.notes;
  if (part === 'name') return sections.card.name;
  if (!sections.story) return undefined;
  if (part === 'profile') return isEmptyProfile(sections.story.profile) ? null : sections.story.profile;
  return sections.story.fields[part];
}

const changeOf = (edit: CharacterEdit, part: EditPart): Changed<unknown> | undefined => (isStoryField(part) ? edit.story?.[part] : edit[part]);
const editParts = (edit: CharacterEdit): EditPart[] => EDIT_PARTS.filter((part) => changeOf(edit, part) !== undefined);
/** The value of a change as `partOf` reads it */
const valueOf = (edit: CharacterEdit, part: EditPart): unknown => (part === 'build' ? edit.build?.value.build : changeOf(edit, part)?.value);

async function partHash(characterId: string, part: EditPart, value: unknown): Promise<string> {
  const bytes = utf8ToBytes(`campaign-realms/character-edit/v1|${characterId}|${part}|${canonical(value)}`);
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))));
}

/** A sheet as it is stored, so both browsers get the same bytes for the approval */
function sheetWith(sheet: CharacterSheetSection, build: Pick<EditedBuild, 'build' | 'references'> | undefined, notes: string | undefined): CharacterSheetSection {
  const { references, ...rest } = sheet;
  const kept = build ? build.references : references;
  const next = parseCharacterSheet(JSON.parse(JSON.stringify({ ...rest, ...(build ? { build: build.build } : {}), ...(notes === undefined ? {} : { notes }), ...(kept ? { references: kept } : {}) })));
  if (!next) throw new Error('invalid-sheet');
  return next;
}

/**
 * The edit that turns `stored` into `draft`, or null when nothing differs.
 * `opened` is what the wizard started from without an earlier edit: picks
 * renamed to their current revision are no change of the DM. Parts of
 * `former` (an edit that still waits) keep what they stood for, so a change of
 * the owner since then is still noticed.
 */
export async function makeEdit(characterId: string, stored: EditableSections, opened: EditableSections, draft: EditableSections, former: CharacterEdit | null): Promise<CharacterEdit | null> {
  const edit: CharacterEdit = { v: EDIT_VERSION };
  for (const part of EDIT_PARTS) {
    const value = partOf(draft, part);
    if (value === undefined || partOf(stored, part) === undefined || canonical(value) === canonical(partOf(opened, part))) continue;
    const base = (former && changeOf(former, part)?.base) ?? (await partHash(characterId, part, partOf(stored, part)));
    if (part === 'build') {
      const { build, references } = draft.sheet;
      edit.build = { base, value: { build, ...(references ? { references } : {}), classLabel: draft.card.classLabel, speciesLabel: draft.card.speciesLabel } };
    } else if (part === 'profile') {
      edit.profile = { base, value: draft.story && !isEmptyProfile(draft.story.profile) ? (draft.story.profile ?? null) : null };
    } else if (part === 'notes') {
      edit.notes = { base, value: draft.sheet.notes };
    } else if (part === 'name') {
      edit.name = { base, value: draft.card.name };
    } else if (draft.story) {
      edit.story = { ...edit.story, [part]: { base, value: draft.story.fields[part] } };
    }
  }
  return editParts(edit).length > 0 ? edit : null;
}

/** Parts the owner changed since the edit was made; parts that hold the new value already are done */
export async function editConflicts(characterId: string, current: EditableSections, edit: CharacterEdit): Promise<EditPart[]> {
  const conflicts: EditPart[] = [];
  for (const part of openParts(current, edit)) {
    const value = partOf(current, part);
    if (value === undefined || (await partHash(characterId, part, value)) !== changeOf(edit, part)?.base) conflicts.push(part);
  }
  return conflicts;
}

/** The parts whose value the character doesn't hold yet */
export const openParts = (current: EditableSections, edit: CharacterEdit): EditPart[] =>
  editParts(edit).filter((part) => canonical(partOf(current, part)) !== canonical(valueOf(edit, part)));

/** The key of the proof: from the sheet's key, and the story's when the edit touches it; null when that one is missing */
async function proofKey(edit: CharacterEdit, keys: EditKeys): Promise<CryptoKey | null> {
  const touchesStory = Boolean(edit.story ?? edit.profile);
  if (touchesStory && !keys.story) return null;
  const parts = [keys.sheet, ...(touchesStory && keys.story ? [keys.story] : [])];
  const material = await crypto.subtle.importKey('raw', new Uint8Array(parts.flatMap((key) => [...key])), 'HKDF', false, ['deriveKey']);
  const info = new Uint8Array(utf8ToBytes('campaign-realms/character-edit-proof/v1'));
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
}
const proofMessage = (characterId: string, edit: CharacterEdit) => new Uint8Array(utf8ToBytes(`${characterId}|${canonical(edit)}`));

/** Shows that the author holds the keys of what the edit changes, bound to the character and every value */
export async function proveEdit(characterId: string, edit: CharacterEdit, keys: EditKeys): Promise<ProvenEdit> {
  const key = await proofKey(edit, keys);
  if (!key) throw new Error('story-key-missing');
  return { edit, proof: bytesToBase64(new Uint8Array(await crypto.subtle.sign('HMAC', key, proofMessage(characterId, edit)))) };
}

/** False also after the character was encrypted anew since: its former keys are gone */
export async function isProven(characterId: string, { edit, proof }: ProvenEdit, keys: EditKeys): Promise<boolean> {
  const key = await proofKey(edit, keys);
  return key !== null && crypto.subtle.verify('HMAC', key, new Uint8Array(base64ToBytes(proof)), proofMessage(characterId, edit));
}

/** The JSON that is sealed; `parseCharacterEdit` reads it */
export const editPayload = ({ edit, proof }: ProvenEdit): object => ({ ...edit, proof });

/** The character with the edit on it, without the parts of `keep`; portraits, companions and everything not named stay */
export function applyEdit(current: EditableSections, edit: CharacterEdit, keep: readonly EditPart[] = []): EditableSections {
  const taken = <T>(part: EditPart, change: Changed<T> | undefined): Changed<T> | undefined => (keep.includes(part) ? undefined : change);
  const build = taken('build', edit.build)?.value;
  const notes = taken('notes', edit.notes)?.value;
  const name = taken('name', edit.name)?.value;
  const profile = taken('profile', edit.profile);
  const texts = STORY_FIELDS.flatMap((field) => {
    const change = taken(field, edit.story?.[field]);
    return change ? [[field, change.value] as const] : [];
  });

  let card = name === undefined ? current.card : { ...current.card, name };
  if (build) {
    const { art, ...rest } = card;
    // As in the wizard: a painted portrait of the former species goes with it
    const former = current.sheet.build.species;
    const isFormer = former !== build.build.species && former !== null && speciesPortraits(former).some((id) => id === art) && !(build.build.species && speciesPortraits(build.build.species).some((id) => id === art));
    card = { ...rest, ...(art && !isFormer ? { art } : {}), classLabel: build.classLabel, speciesLabel: build.speciesLabel, level: build.build.level };
  }
  const { story } = current;
  if (!story || (!profile && texts.length === 0)) return { card, sheet: build || notes !== undefined ? sheetWith(current.sheet, build, notes) : current.sheet, story };
  const { profile: formerProfile, ...restStory } = story;
  const nextProfile = profile ? profile.value : formerProfile;
  return {
    card,
    sheet: build || notes !== undefined ? sheetWith(current.sheet, build, notes) : current.sheet,
    story: { ...restStory, fields: { ...story.fields, ...Object.fromEntries(texts) }, ...(nextProfile ? { profile: nextProfile } : {}) },
  };
}

/** Whether a section reads differently now */
export const sectionChanged = (before: unknown, after: unknown): boolean => canonical(before) !== canonical(after);

function parseChanged<T>(value: unknown, parse: (value: unknown) => T | undefined): Changed<T> | null {
  const entry = objectWith(value, ['base', 'value']);
  if (!entry || !isHash(entry.base)) return null;
  const parsed = parse(entry.value);
  return parsed === undefined ? null : { base: entry.base, value: parsed };
}

/** The section parsers judge single values, so an edit never holds what a section could not */
const parseName = (value: unknown): string | undefined =>
  parseCharacterCard({ version: SECTION_VERSION, name: value, portrait: null, classLabel: '', speciesLabel: '', level: 1 })?.name;
const parseStoryText = (field: StoryField) => (value: unknown): string | undefined =>
  typeof value === 'string' ? parseCharacterStory({ version: SECTION_VERSION, fields: { [field]: value } })?.fields[field] : undefined;

function parseEditedBuild(value: unknown): EditedBuild | undefined {
  const entry = objectWith(value, ['build', 'references', 'classLabel', 'speciesLabel']);
  if (!entry) return undefined;
  const sheet = parseCharacterSheet({ version: SECTION_VERSION, build: entry.build, notes: '', ...(entry.references === undefined ? {} : { references: entry.references }) });
  const card = sheet && parseCharacterCard({ version: SECTION_VERSION, name: '-', portrait: null, classLabel: entry.classLabel, speciesLabel: entry.speciesLabel, level: sheet.build.level });
  if (!card) return undefined;
  return { build: sheet.build, ...(sheet.references ? { references: sheet.references } : {}), classLabel: card.classLabel, speciesLabel: card.speciesLabel };
}

const isHash = (value: unknown): value is string => typeof value === 'string' && value.length === 44 && BASE64.test(value);

/** Strict parser of a decrypted edit; null on anything unexpected */
export function parseCharacterEdit(value: unknown): ProvenEdit | null {
  const entry = objectWith(value, ['v', 'proof', 'build', 'notes', 'name', 'profile', 'story']);
  if (!entry || entry.v !== EDIT_VERSION || !isHash(entry.proof)) return null;
  const edit: CharacterEdit = { v: EDIT_VERSION };
  if (entry.build !== undefined) {
    const build = parseChanged(entry.build, parseEditedBuild);
    if (!build) return null;
    edit.build = build;
  }
  if (entry.notes !== undefined) {
    const notes = parseChanged(entry.notes, (text) => parseNotes(text) ?? undefined);
    if (!notes) return null;
    edit.notes = notes;
  }
  if (entry.name !== undefined) {
    const name = parseChanged(entry.name, parseName);
    if (!name) return null;
    edit.name = name;
  }
  if (entry.profile !== undefined) {
    const profile = parseChanged<CharacterProfile | null>(entry.profile, (facts) => (facts === null ? null : (parseCharacterProfile(facts) ?? undefined)));
    if (!profile) return null;
    edit.profile = profile;
  }
  if (entry.story !== undefined) {
    const texts = objectWith(entry.story, STORY_FIELDS);
    if (!texts) return null;
    for (const field of STORY_FIELDS) {
      if (texts[field] === undefined) continue;
      const text = parseChanged(texts[field], parseStoryText(field));
      if (!text) return null;
      edit.story = { ...edit.story, [field]: text };
    }
  }
  return editParts(edit).length > 0 ? { edit, proof: entry.proof } : null;
}
