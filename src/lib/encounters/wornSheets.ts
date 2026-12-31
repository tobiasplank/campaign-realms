/**
 * Derived sheets of a fight as the characters stand there now: what they wear
 * and are attuned to changes during it, and with it Armor Class and attacks
 * (feedback of 2026-12-29). Pure except for `renewedSheet`, which reads what
 * another member's character wears now (DM roles).
 */
import { fetchCampaignState } from '../characters/client';
import { openGrantedSection } from '../characters/sharing';
import type { CampaignCharacterRecord } from '../characters/wire';
import { campaignPlaySheet } from '../items/carried';
import type { CharacterPlayState } from '../play/state';
import { loadCharacterSheets, type DerivedSheet, type InitiativeInput } from './initiative';

/** The part of a play state a sheet depends on */
const wornKey = (play: CharacterPlayState | undefined): string => JSON.stringify([play?.equipped, play?.attuned ?? [], play?.restChoices, play?.restBase]);

/** Whether a sheet still counts what the character wears; hit points and slots change nothing in it */
export const wears = (derived: DerivedSheet, play: CharacterPlayState): boolean => wornKey(derived.play) === wornKey(play);

/** The sheet with what the character wears now; the same one while nothing changed */
export const rewear = (derived: DerivedSheet, play: CharacterPlayState): DerivedSheet =>
  wears(derived, play) ? derived : { ...derived, play, sheet: campaignPlaySheet(derived.build, derived.content, { ledger: derived.ledger, play, revision: derived.revision }) };

/** The sheet of another member's character with its newest play state, and its inventory read again; null when it wears the same */
export async function renewedSheet(input: Omit<InitiativeInput, 'own' | 'shared'>, record: CampaignCharacterRecord, held: DerivedSheet): Promise<DerivedSheet | null> {
  const { sections, keyVersion } = await fetchCampaignState(input.campaignId, record.publicId);
  if (keyVersion !== record.keyVersion || !sections.state) return null;
  const play = await openGrantedSection(record.id, 'state', sections.state, record.owner.signingKeys, input.keys);
  if (!play.ok || wears(held, play.value)) return null;
  const sheets = await loadCharacterSheets({ ...input, own: [], shared: [{ ...record, sections: { ...record.sections, state: sections.state } }], ledgers: 'all' });
  return sheets.get(record.id) ?? null;
}

/** Answers in the order they were asked for: null for one that a later question overtook */
export function newestOnly<T>(): (load: Promise<T>) => Promise<T | null> {
  let asked = 0;
  return async (load) => {
    const number = ++asked;
    const answer = await load;
    return number === asked ? answer : null;
  };
}
