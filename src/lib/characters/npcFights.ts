/**
 * Whether a character takes part in open fights from before the bookings
 * (20261227180000_npc_outside_fights.sql). The database holds back every
 * character for them, because who joined stands only in the encrypted events:
 * the browser reads these and takes the fights out that the character never
 * joined. Someone who left, fled or fell has joined. A fight that can't be
 * read as a whole stays in the way, but says so instead of claiming the
 * character is in it.
 */
import type { Identity } from '../crypto/identity';
import { loadRunningEncounter, readsWhole, type LoadedEncounter } from '../encounters/client';
import { joiningCharacters } from '../encounters/sending';
import type { NpcCheck } from './convertToNpc';
import type { AbsentFight, NpcBlocker } from './npcBlockers';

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

/** What is left in the way, and the fights the character never joined, for `convertToNpc` */
export async function withoutAbsent({ blockers, untracked }: NpcCheck, campaignId: string, identity: Identity, characterId: string): Promise<{ blockers: NpcBlocker[]; absent: AbsentFight[] }> {
  const absent: AbsentFight[] = [];
  const left = await Promise.all(
    blockers.map(async (blocker): Promise<NpcBlocker[]> => {
      if (!blocker.refId || !untracked.includes(blocker.refId) || (blocker.reason !== 'fight_running' && blocker.reason !== 'fight_paused')) return [blocker];
      const loaded = await readFight(blocker, campaignId, identity);
      if (!loaded) return [{ reason: 'fight_unsure', refId: blocker.refId }];
      if (joiningCharacters(loaded.events).includes(characterId)) return [blocker];
      absent.push({ id: blocker.refId, seq: loaded.events.length });
      return [];
    }),
  );
  return { blockers: left.flat(), absent };
}
