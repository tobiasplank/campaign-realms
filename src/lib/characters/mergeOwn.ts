/**
 * The owner saves the character in the wizard while another of their devices
 * took over what a DM role had changed (editStore.ts): both go together as
 * long as they changed different parts. Loaded only when the server refused a
 * save because of a newer revision.
 */
import type { Identity } from '../crypto/identity';
import { CharacterApiError, fetchOwnCharacter, openOwnSection, type SectionHandle } from './client';
import { applyEdit, editConflicts, makeEdit, type EditableSections } from './edits';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What `mine` changed since `base`, on top of `theirs`; null when both changed the same part */
export async function mergeSections(characterId: string, base: EditableSections, mine: EditableSections, theirs: EditableSections): Promise<EditableSections | null> {
  const edit = await makeEdit(characterId, base, base, mine, null);
  if (edit && (await editConflicts(characterId, theirs, edit)).length > 0) return null;
  const next = edit ? applyEdit(theirs, edit) : theirs;
  // DM roles never touch these
  const { portrait, art, ...card } = next.card;
  const pictured = same([base.card.portrait, base.card.art], [mine.card.portrait, mine.card.art]) ? { portrait, art } : { portrait: mine.card.portrait, art: mine.card.art };
  const { companions, ...sheet } = next.sheet;
  const joined = same(base.sheet.companions, mine.sheet.companions) ? companions : mine.sheet.companions;
  return {
    card: { ...card, portrait: pictured.portrait, ...(pictured.art ? { art: pictured.art } : {}) },
    sheet: { ...sheet, ...(joined ? { companions: joined } : {}) },
    // A story written for the first time here: no DM role could change one
    story: next.story ?? mine.story,
  };
}

export interface NewerSections {
  sections: EditableSections;
  /** What the server holds: the next saves go on from there */
  stored: EditableSections;
  handles: { card: SectionHandle; sheet: SectionHandle; story?: SectionHandle };
}

/** The sections to save on top of what the server holds now; null when only the owner can decide */
export async function onTopOfNewer(characterId: string, keyVersion: number, base: EditableSections, mine: EditableSections, identity: Identity): Promise<NewerSections | null> {
  const record = await fetchOwnCharacter(characterId);
  if (!record || record.keyVersion !== keyVersion || record.rekeyRequired) return null;
  const [card, sheet, story] = await Promise.all([
    openOwnSection(characterId, 'card', record.sections.card, identity),
    openOwnSection(characterId, 'sheet', record.sections.sheet, identity),
    openOwnSection(characterId, 'story', record.sections.story, identity),
  ]);
  if (!card.ok || !sheet.ok || (!story.ok && story.reason !== 'missing')) throw new CharacterApiError(500, 'damaged');
  const stored = { card: card.value, sheet: sheet.value, story: story.ok ? story.value : null };
  const sections = await mergeSections(characterId, base, mine, stored);
  return sections && { sections, stored, handles: { card: card.handle, sheet: sheet.handle, ...(story.ok ? { story: story.handle } : {}) } };
}
