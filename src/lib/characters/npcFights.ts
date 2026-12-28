/**
 * Whether a character takes part in the campaign's open fights
 * (20261227230000_npc_after_leaving_a_fight.sql). The database only knows who
 * ever joined, and for fights from before the bookings not even that; who is
 * in stands in the encrypted events. The browser reads them and takes out the
 * fights the character never joined or was taken out of. What happened to it
 * before has to be on its sheet first: the NPC no longer takes it over.
 * Someone who fled or fell is still in. A fight that can't be read as a whole
 * stays in the way, but says so instead of claiming the character is in it.
 */
import type { Identity } from '../crypto/identity';
import { loadRunningEncounter, readsWhole, type LoadedEncounter } from '../encounters/client';
import { stateOf } from '../encounters/openedFights';
import { bookedThrough, effectsOf } from '../encounters/pcSync';
import { emptyPlayState, type CharacterPlayState } from '../play/state';
import { openOwnSection } from './client';
import type { NpcCheck } from './convertToNpc';
import type { AbsentFight, NpcBlocker } from './npcBlockers';
import type { CharacterRecord } from './wire';

/** Events are numbered without gaps: with as many as the last number, none is locked, damaged or missing before it */
const readToTheEnd = (loaded: LoadedEncounter): boolean => readsWhole(loaded) && loaded.unreadable === 0 && loaded.events.length > 0 && loaded.events.at(-1)?.seq === loaded.events.length;

async function readFight({ reason, refId }: NpcBlocker, campaignId: string, identity: Identity): Promise<LoadedEncounter | null> {
  if (!refId) return null;
  try {
    // Only paused fights are asked for by id
    const loaded = await (reason === 'fight_running' ? loadRunningEncounter(campaignId, identity) : loadRunningEncounter(campaignId, identity, refId));
    const shown = reason === 'fight_running' ? loaded.encounter?.id === refId : loaded.paused.some((item) => item.id === refId);
    return shown && readToTheEnd(loaded) ? loaded : null;
  } catch (err) {
    console.error('[characters] Reading an open fight failed:', err);
    return null;
  }
}

/** Whether the play state holds everything the fight did to the character */
function tookOver(loaded: LoadedEncounter, play: CharacterPlayState, fightId: string, characterId: string): boolean {
  const { effects, reported } = effectsOf(loaded.events, loaded.authority, characterId);
  const booked = Math.max(bookedThrough(play, fightId), reported);
  return effects.every((effect) => effect.rev <= booked);
}

/** What is left in the way, and the fights the character takes no part in, for `convertToNpc` */
export async function withoutAbsent({ blockers, untracked }: NpcCheck, campaignId: string, identity: Identity, { id, sections }: Pick<CharacterRecord, 'id' | 'sections'>): Promise<{ blockers: NpcBlocker[]; absent: AbsentFight[] }> {
  const absent: AbsentFight[] = [];
  const stored = blockers.length > 0 ? await openOwnSection(id, 'state', sections.state, identity) : null;
  // A damaged play state stops the conversion later on (`convertToNpc`)
  const play = stored?.ok ? stored.value : emptyPlayState();
  const left = await Promise.all(
    blockers.map(async (blocker): Promise<NpcBlocker[]> => {
      if (!blocker.refId || !untracked.includes(blocker.refId) || (blocker.reason !== 'fight_running' && blocker.reason !== 'fight_paused')) return [blocker];
      const loaded = await readFight(blocker, campaignId, identity);
      if (!loaded) return [{ reason: 'fight_unsure', refId: blocker.refId }];
      if (stateOf(loaded).combatants.some((item) => item.characterId === id)) return [blocker];
      // Opening the sheet takes it over
      if (!tookOver(loaded, play, blocker.refId, id)) return [{ reason: 'fight_result', refId: blocker.refId }];
      absent.push({ id: blocker.refId, seq: loaded.events.length });
      return [];
    }),
  );
  return { blockers: left.flat(), absent };
}
