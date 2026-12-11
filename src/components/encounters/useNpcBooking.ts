/**
 * Books changes to NPCs in the running encounter into their play state, in
 * a DM role's browser: damage, healing, temporary hit points and conditions
 * land on the NPC page as they happen. The play state remembers the last
 * booked event, so several DM roles or tabs book each change once; a
 * revision conflict (someone else saved first) is retried on fresh data.
 */
import { useEffect, useRef } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { CharacterApiError } from '../../lib/characters/client';
import type { Identity } from '../../lib/crypto/identity';
import type { LoadedEncounter } from '../../lib/encounters/client';
import { npcRulesContent } from '../../lib/encounters/npcCombat';
import { bookNpcBuild, bookNpcStatBlock, npcChanges } from '../../lib/encounters/npcSync';
import { deriveState, type EncounterState } from '../../lib/encounters/state';
import { fetchNpcs, openNpcSection, openNpcSectionWith, saveNpcSection } from '../../lib/npcs/client';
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
  /** Latest change per NPC already booked or queued */
  const scheduled = useRef(new Map<string, number>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const content = useRef<Promise<RulesContent> | null>(null);

  useEffect(() => {
    const encounter = loaded?.encounter;
    if (!enabled || !keys || !loaded || !encounter) return;
    const derived = deriveState(loaded.events, loaded.authority);
    const due = [...npcChanges(derived)].filter(([npcId, seq]) => seq > (scheduled.current.get(npcId) ?? 0));
    if (due.length === 0) return;
    for (const [npcId, seq] of due) scheduled.current.set(npcId, seq);

    const rules = () => (content.current ??= npcRulesContent(campaignId, keys, identity, sources));

    /** Books one NPC; true when done, false after a revision conflict */
    const bookOne = async (npcId: string, state: EncounterState): Promise<boolean> => {
      const list = await fetchNpcs(campaignId);
      const record = list.records.find((item) => item.id === npcId);
      if (!record) return true;
      try {
        if (record.settings.combat === 'statblock') {
          const [sheet, play] = await Promise.all([
            openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity),
            openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity),
          ]);
          if (!sheet.ok || !play.ok) return true;
          const result = bookNpcStatBlock(play.value, creatureMaxHp(sheet.value.statBlock), encounter.id, state, npcId);
          if (result.booked > 0) await saveNpcSection(campaignId, npcId, 'state', result.state as never, play.handle, keys, identity);
        } else if (record.settings.combat === 'build') {
          const [sheet, play] = await Promise.all([openNpcSection(record, 'sheet', list, keys, identity), openNpcSection(record, 'state', list, keys, identity)]);
          if (!sheet.ok || !play.ok) return true;
          const rulesContent = await rules();
          const limits = playLimits(deriveCharacterSheet(sheet.value.build, rulesContent), rulesContent);
          const result = bookNpcBuild(play.value, limits, encounter.id, state, npcId);
          if (result.booked > 0) await saveNpcSection(campaignId, npcId, 'state', result.state, play.handle, keys, identity);
        }
        return true;
      } catch (err) {
        if (err instanceof CharacterApiError && err.status === 409) return false;
        throw err;
      }
    };

    queue.current = queue.current.then(async () => {
      for (const [npcId] of due) {
        try {
          let done = false;
          for (let attempt = 0; attempt < ATTEMPTS && !done; attempt++) done = await bookOne(npcId, derived);
          if (!done) throw new Error('revision conflict');
        } catch (err) {
          console.error('[encounters] Booking NPC changes failed:', err);
          // Tried again with the next change
          scheduled.current.delete(npcId);
        }
      }
    });
  }, [campaignId, identity, keys, loaded, sources, enabled]);
}
