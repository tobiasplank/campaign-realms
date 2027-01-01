/**
 * Books changes to NPCs in the running encounter into their play state, in
 * a DM role's browser: damage, healing, temporary hit points and conditions
 * land on the NPC page as they happen. The play state remembers the last
 * booked event, so several DM roles or tabs book each change once; a
 * revision conflict (someone else saved first) is retried on fresh data.
 * Paused fights are booked first, in the order they were paused. A fight this
 * browser lacks a key of is left to others or to the moment the key arrives.
 * Changes to an NPC of a former member whose values can't be right wait until
 * a DM confirms it, as long as the fight runs.
 * Loads on its own once a fight has NPCs (`lateBooker`,
 * `src/components/encounters/useNpcBooking.ts`).
 */
import type { CampaignKeys } from '../campaign/keys';
import { CharacterApiError } from '../characters/client';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import { openNpcSection, openNpcSectionWith } from '../npcs/client';
import { fetchCheckedNpcs } from '../npcs/formerValues';
import { saveNpcSection } from '../npcs/saving';
import { parseNpcStatBlockPlay, parseNpcStatBlockSheet } from '../npcs/statBlock';
import { creatureMaxHp } from '../play/companions';
import { playLimits } from '../play/state';
import type { ContentSource, RulesContent } from '../rules/srd521/content';
import { deriveCharacterSheet } from '../rules/srd521/derive';
import { readsWhole, type LoadedEncounter } from './client';
import { reloadFight } from './liveFight';
import { npcRulesContent } from './npcCombat';
import { bookNpcBuild, bookNpcStatBlock, npcChanges } from './npcSync';
import { stateOf } from './openedFights';
import { loadPausedEncounters, openFights } from './pastFights';
import type { EncounterState } from './state';

const ATTEMPTS = 3;
/** Nobody tells the page that a DM confirmed an NPC, so a running fight asks again */
const CONFIRMED_MS = 30_000;

/** A fight as the page showed it at one moment */
export interface NpcWork {
  campaignId: string;
  identity: Identity;
  keys: CampaignKeys;
  loaded: LoadedEncounter;
  sources: readonly ContentSource[];
}

export type NpcBooker = (work: NpcWork) => Promise<void>;

export function npcBooker(): NpcBooker {
  /** Latest change per fight and NPC already booked or queued */
  const scheduled = new Map<string, number>();
  let queue: Promise<void> = Promise.resolve();
  let content: Promise<RulesContent> | null = null;
  /** Fights with changes to an NPC a former member wrote and no DM confirmed yet */
  const waiting = new Set<string>();
  let asking: ReturnType<typeof setTimeout> | null = null;

  return ({ campaignId, identity, keys, loaded, sources }) => {
    const open = openFights(loaded);

    const rules = () => (content ??= npcRulesContent(campaignId, keys, identity, sources));

    /** Books one NPC; 'waits' until a DM confirms it, 'conflict' when someone else saved first */
    const bookOne = async (encounterId: string, npcId: string, state: EncounterState): Promise<'done' | 'waits' | 'conflict'> => {
      const list = await fetchCheckedNpcs(campaignId, keys, identity, [npcId]);
      const record = list.records.find((item) => item.id === npcId);
      if (!record) return 'done';
      try {
        if (record.settings.combat === 'statblock') {
          const [sheet, play] = await Promise.all([
            openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity),
            openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity),
          ]);
          if (!sheet.ok || !play.ok) return 'done';
          if (!mayUse(sheet) || !mayUse(play)) return 'waits';
          const result = bookNpcStatBlock(play.value, creatureMaxHp(sheet.value.statBlock), encounterId, state, npcId, open);
          if (result.booked > 0) await saveNpcSection(campaignId, npcId, 'state', result.state, play.handle, keys, identity);
        } else if (record.settings.combat === 'build') {
          const [sheet, play] = await Promise.all([openNpcSection(record, 'sheet', list, keys, identity), openNpcSection(record, 'state', list, keys, identity)]);
          if (!sheet.ok || !play.ok) return 'done';
          if (!mayUse(sheet) || !mayUse(play)) return 'waits';
          const rulesContent = await rules();
          const limits = playLimits(deriveCharacterSheet(sheet.value.build, rulesContent), rulesContent, null);
          const result = bookNpcBuild(play.value, limits, encounterId, state, npcId, open);
          if (result.booked > 0) await saveNpcSection(campaignId, npcId, 'state', result.state, play.handle, keys, identity);
        }
        return 'done';
      } catch (err) {
        if (err instanceof CharacterApiError && err.status === 409) return 'conflict';
        throw err;
      }
    };

    const bookFight = async (encounterId: string, fight: LoadedEncounter) => {
      if (!readsWhole(fight)) return;
      const derived = stateOf(fight);
      waiting.delete(encounterId);
      for (const [npcId, seq] of npcChanges(derived)) {
        const key = `${encounterId}:${npcId}`;
        if (seq <= (scheduled.get(key) ?? 0)) continue;
        scheduled.set(key, seq);
        try {
          let answer = await bookOne(encounterId, npcId, derived);
          for (let attempt = 1; attempt < ATTEMPTS && answer === 'conflict'; attempt++) answer = await bookOne(encounterId, npcId, derived);
          if (answer === 'conflict') throw new Error('revision conflict');
          if (answer === 'waits') {
            waiting.add(encounterId);
            scheduled.delete(key);
          }
        } catch (err) {
          console.error('[encounters] Booking NPC changes failed:', err);
          // Tried again with the next change
          scheduled.delete(key);
        }
      }
    };

    queue = queue.then(async () => {
      try {
        for (const fight of await loadPausedEncounters(campaignId, loaded.paused, identity)) await bookFight(fight.id, fight.loaded);
        const { encounter, ended } = loaded;
        if (encounter) await bookFight(encounter.id, loaded);
        // Confirmed shortly before the end: the last chance for what waited
        else if (ended && waiting.has(ended.id)) await bookFight(ended.id, loaded);
        if (encounter && waiting.has(encounter.id))
          asking ??= setTimeout(() => {
            asking = null;
            reloadFight(campaignId, identity.userId);
          }, CONFIRMED_MS);
      } catch (err) {
        console.error('[encounters] Loading paused fights failed:', err);
      }
    });
    return queue;
  };
}
