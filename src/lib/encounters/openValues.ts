/**
 * What fights changed on sheets whose owner's device hasn't taken it over yet:
 * read for the dialog that shows it (`DeleteFightDialog`), and handed over by
 * itself when a DM role starts the next fight (Goobi, 2026-12-26). A sheet
 * that changed since is never touched without asking: somebody may have
 * entered the damage by hand, or rested.
 */
import type { CampaignKeys } from '../campaign/keys';
import { fetchCampaignRecords } from '../characters/client';
import { openGrantedSection } from '../characters/sharing';
import type { Identity } from '../crypto/identity';
import { envelopeFor } from '../play/requests';
import { openedPlayState, playLimits } from '../play/state';
import type { ContentSource } from '../rules/srd521/content';
import { readsWhole } from './client';
import { handOverResult, loadBookings, loadEndedEncounter, loadPastFights, type PastFight } from './pastFights';
import { loadCharacterSheets } from './initiative';
import { everOf, stateOf } from './openedFights';
import { changedFields, fightResult, resultRequest, type FightResult } from './result';

export interface ValuesInput {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  sources: readonly ContentSource[];
}

/** A character's values, or only its name when they can't be read here */
export interface Person {
  name: string;
  values: { key: { key: Uint8Array; keyVersion: number }; result: FightResult } | null;
}

/** The values of everyone in the fight, as their own devices would book them */
export async function loadPeople({ campaignId, keys, identity, sources }: ValuesInput, fight: Pick<PastFight, 'id'>, characterIds: readonly string[]): Promise<Map<string, Person>> {
  const [ended, all] = await Promise.all([loadEndedEncounter(campaignId, fight.id, identity), fetchCampaignRecords(campaignId)]);
  const records = all.filter((record) => characterIds.includes(record.id));
  const state = stateOf(ended);
  const sheets = await loadCharacterSheets({ campaignId, keys, identity, sources, own: [], shared: records });
  const people = new Map<string, Person>();
  for (const record of records) {
    const fighter = everOf(state, record.id)[0];
    const [card, play] = await Promise.all([
      openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys).catch(() => null),
      openGrantedSection(record.id, 'state', record.sections.state, record.owner.signingKeys, keys).catch(() => null),
    ]);
    const name = card?.ok ? card.value.name : (fighter?.name ?? '');
    const derived = sheets.get(record.id);
    // Values from a part of the fight would be wrong ones
    if (!fighter || !derived || !play?.ok || !readsWhole(ended)) {
      people.set(record.id, { name, values: null });
      continue;
    }
    const limits = playLimits(derived.sheet, derived.content, derived.revision);
    people.set(record.id, { name, values: { key: play.handle, result: fightResult(openedPlayState(play.value, limits), limits, fight.id, ended.events, ended.authority, record.id) } });
  }
  return people;
}

/**
 * Whether a DM role has to look before the fight is booked on this sheet: it
 * was stored after the fight, or during it by a device that booked nothing of
 * the fight, so its values may hold the fight already.
 */
export function changedSince(result: FightResult, fight: Pick<PastFight, 'startedAt' | 'endedAt'>, storedAt: string | undefined): boolean {
  if (changedFields(result).length === 0) return false;
  return !storedAt || Date.parse(storedAt) > Date.parse(result.booked > 0 ? fight.endedAt : fight.startedAt);
}

/** A fight with characters a DM role has to look at */
export interface FightToAsk {
  fight: PastFight;
  characterIds: string[];
}

/**
 * Hands over every open value nobody has to look at, the oldest fight first.
 * Returns the last fight when some of its values need a look; what can't be
 * read here or belongs to older fights stays in the history.
 */
export async function handOverOpenValues(input: ValuesInput): Promise<FightToAsk | null> {
  const { fights, unconfirmed } = await loadPastFights(input.campaignId);
  const open = fights.filter((fight) => fight.tracked && unconfirmed.includes(fight.id)).sort((a, b) => a.endedAt.localeCompare(b.endedAt));
  let ask: FightToAsk | null = null;
  /** Their earlier fight waits for a look: a later one is booked on top of it */
  const waiting = new Set<string>();
  for (const fight of open) {
    const { bookings, lastSeq, stored } = await loadBookings(input.campaignId, fight.id);
    const missing = bookings.filter((item) => item.state === 'missing').map((item) => item.characterId);
    if (missing.length === 0) continue;
    const last = fight.id === fights[0]?.id;
    const storedAt = (id: string) => stored.find((item) => item.characterId === id)?.at;
    // Nobody is asked about older fights, so sheets that changed since aren't opened for them with every start
    const looked = last ? missing : missing.filter((id) => Date.parse(storedAt(id) ?? '') <= Date.parse(fight.endedAt));
    for (const id of missing) if (!looked.includes(id)) waiting.add(id);
    if (looked.length === 0) continue;
    const people = await loadPeople(input, fight, looked);
    const characterIds: string[] = [];
    for (const id of looked) {
      const values = people.get(id)?.values;
      if (!values) {
        waiting.add(id);
        continue;
      }
      if (waiting.has(id) || changedSince(values.result, fight, storedAt(id))) {
        waiting.add(id);
        characterIds.push(id);
        continue;
      }
      try {
        const body = resultRequest(values.result, fight.id, lastSeq, values.result.after, Date.now());
        await handOverResult(input.campaignId, fight.id, id, await envelopeFor(values.key.key, id, values.key.keyVersion, body));
      } catch (err) {
        // Its own device was faster, or the fight is too long for one request: nothing is lost, it stays in the history
        waiting.add(id);
        console.error('[encounters] Handing over open values failed:', err);
      }
    }
    if (last && characterIds.length > 0) ask = { fight, characterIds };
  }
  return ask;
}
