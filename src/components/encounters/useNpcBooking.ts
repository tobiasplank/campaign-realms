/**
 * Books changes to NPCs in the running encounter into their play state, in
 * a DM role's browser: damage, healing, temporary hit points and conditions
 * land on the NPC page as they happen. The play state remembers the last
 * booked event, so several DM roles or tabs book each change once; a
 * revision conflict (someone else saved first) is retried on fresh data.
 * Paused fights are booked first, in the order they were paused. A fight this
 * browser lacks a key of is left to others or to the moment the key arrives.
 */
import { useEffect, useRef } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { CharacterApiError } from '../../lib/characters/client';
import { mayUse } from '../../lib/crypto/formerMembers';
import type { Identity } from '../../lib/crypto/identity';
import { readsWhole, type LoadedEncounter } from '../../lib/encounters/client';
import { loadPausedEncounters, openFights } from '../../lib/encounters/pastFights';
import { npcRulesContent } from '../../lib/encounters/npcCombat';
import { bookNpcBuild, bookNpcStatBlock, npcChanges } from '../../lib/encounters/npcSync';
import { stateOf } from '../../lib/encounters/openedFights';
import type { EncounterState } from '../../lib/encounters/state';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../../lib/npcs/client';
import { saveNpcSection } from '../../lib/npcs/saving';
import { parseNpcStatBlockPlay, parseNpcStatBlockSheet } from '../../lib/npcs/statBlock';
import { creatureMaxHp } from '../../lib/play/companions';
import { playLimits } from '../../lib/play/state';
import type { ContentSource, RulesContent } from '../../lib/rules/srd521/content';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';

const ATTEMPTS = 3;

export interface NpcBookingInput {
  campaignId: string;
  identity: Identity;
  /** Null until loaded; nothing is booked without them */
  keys: CampaignKeys | null;
  loaded: LoadedEncounter | null;
  sources: readonly ContentSource[];
  /** DM roles only */
  enabled: boolean;
}

export function useNpcBooking({ campaignId, identity, keys, loaded, sources, enabled }: NpcBookingInput) {
  /** Latest change per fight and NPC already booked or queued */
  const scheduled = useRef(new Map<string, number>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const content = useRef<Promise<RulesContent> | null>(null);

  useEffect(() => {
    if (!enabled || !keys || !loaded || (!loaded.encounter && loaded.paused.length === 0)) return;
    const open = openFights(loaded);

    const rules = () => (content.current ??= npcRulesContent(campaignId, keys, identity, sources));

    /** Books one NPC; true when done, false after a revision conflict */
    const bookOne = async (encounterId: string, npcId: string, state: EncounterState): Promise<boolean> => {
      const list = await fetchNpcs(campaignId);
      const record = list.records.find((item) => item.id === npcId);
      if (!record) return true;
      try {
        if (record.settings.combat === 'statblock') {
          const [sheet, play] = await Promise.all([
            openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity),
            openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity),
          ]);
          if (!sheet.ok || !play.ok || !mayUse(sheet) || !mayUse(play)) return true;
          const result = bookNpcStatBlock(play.value, creatureMaxHp(sheet.value.statBlock), encounterId, state, npcId, open);
          if (result.booked > 0) await saveNpcSection(campaignId, npcId, 'state', result.state, play.handle, keys, identity);
        } else if (record.settings.combat === 'build') {
          const [sheet, play] = await Promise.all([openNpcSection(record, 'sheet', list, keys, identity), openNpcSection(record, 'state', list, keys, identity)]);
          if (!sheet.ok || !play.ok || !mayUse(sheet) || !mayUse(play)) return true;
          const rulesContent = await rules();
          const limits = playLimits(deriveCharacterSheet(sheet.value.build, rulesContent), rulesContent, null);
          const result = bookNpcBuild(play.value, limits, encounterId, state, npcId, open);
          if (result.booked > 0) await saveNpcSection(campaignId, npcId, 'state', result.state, play.handle, keys, identity);
        }
        return true;
      } catch (err) {
        if (err instanceof CharacterApiError && err.status === 409) return false;
        throw err;
      }
    };

    const bookFight = async (encounterId: string, fight: LoadedEncounter) => {
      if (!readsWhole(fight)) return;
      const derived = stateOf(fight);
      for (const [npcId, seq] of npcChanges(derived)) {
        const key = `${encounterId}:${npcId}`;
        if (seq <= (scheduled.current.get(key) ?? 0)) continue;
        scheduled.current.set(key, seq);
        try {
          let done = false;
          for (let attempt = 0; attempt < ATTEMPTS && !done; attempt++) done = await bookOne(encounterId, npcId, derived);
          if (!done) throw new Error('revision conflict');
        } catch (err) {
          console.error('[encounters] Booking NPC changes failed:', err);
          // Tried again with the next change
          scheduled.current.delete(key);
        }
      }
    };

    queue.current = queue.current.then(async () => {
      try {
        for (const fight of await loadPausedEncounters(campaignId, loaded.paused, identity)) await bookFight(fight.id, fight.loaded);
        if (loaded.encounter) await bookFight(loaded.encounter.id, loaded);
      } catch (err) {
        console.error('[encounters] Loading paused fights failed:', err);
      }
    });
  }, [campaignId, identity, keys, loaded, sources, enabled]);
}
