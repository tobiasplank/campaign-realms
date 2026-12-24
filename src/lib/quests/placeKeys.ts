/**
 * Who is at a place, as an audience key (plan
 * 20261219_plan_ui_feedback_round, F3): shared by everything shown "by
 * place", the notice boards and the shops, so that neither loads the other.
 */
import type { WikiRecipients } from '../wiki/store';
import { descendantIds, type WorldGraph } from '../world';
import type { WhereaboutsPayload } from '../world/whereabouts';
import { placeAudience } from './board';

/** The audience key of a place, for the current whereabouts and parties */
export function placeKeys(graph: WorldGraph, whereabouts: WhereaboutsPayload, recipients: Pick<WikiRecipients, 'characters' | 'memberships'>): (worldId: string) => string {
  const characterIds = recipients.characters.map((character) => character.characterId);
  const cache = new Map<string, string>();
  return (worldId) => {
    let key = cache.get(worldId);
    if (key === undefined) {
      key = placeAudience(worldId, descendantIds(graph, worldId), characterIds, whereabouts, recipients.memberships);
      cache.set(worldId, key);
    }
    return key;
  };
}
