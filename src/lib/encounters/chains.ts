/**
 * Whether the painting of characters in chains (`event-caught`, plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5) fits a capture: only when a humanoid was among the pursuers, since
 * wolves put nobody in chains. Told only from what every member already
 * sees: a player character, the fog picture or the shown kind of a creature,
 * or the SRD picture, whose path names its entry. An NPC counts as a humanoid
 * unless its picture shows something else: an assumption for everyone, so it
 * tells nothing about the NPC. Anything else (a hidden opponent) counts as
 * unknown, and unknown shows no painting.
 */
import type { Combatant } from './state';

type Pursuer = Pick<Combatant, 'kind' | 'hidden' | 'creatureType' | 'image'>;

/** `true` when a humanoid is certain, otherwise the SRD monsters to ask about */
export function chainClues(pursuers: readonly Pursuer[]): true | string[] {
  const slugs = new Set<string>();
  for (const { kind, hidden, creatureType, image } of pursuers) {
    if (kind === 'pc' || creatureType === 'humanoid') return true;
    // DM roles know more of a hidden opponent than players; both see the same
    if (hidden) continue;
    if (kind === 'npc' && (!image || 'portrait' in image)) return true;
    if (image && 'art' in image && image.art === 'monster-humanoid') return true;
    const slug = image && 'srd' in image ? /^monster\/([^/]+)\//.exec(image.srd)?.[1] : undefined;
    if (slug) slugs.add(slug);
  }
  return [...slugs];
}

/** Whether one of these SRD monsters is a humanoid; a failed lookup says no */
export async function anyHumanoid(slugs: readonly string[], typeOf: (slug: string) => Promise<string | null>): Promise<boolean> {
  const types = await Promise.all(slugs.map((slug) => typeOf(slug).catch(() => null)));
  return types.includes('humanoid');
}
