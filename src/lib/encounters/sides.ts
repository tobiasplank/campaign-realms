/**
 * The four sides of an encounter and the camps they make up (phase P5c; split
 * from prepared.ts for the factions, plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1). A side is
 * the base of every faction: it decides loot, Experience Points and defaults.
 */
export const ENCOUNTER_SIDES = ['players', 'allies', 'enemies', 'neutral'] as const;
export type EncounterSide = (typeof ENCOUNTER_SIDES)[number];

/** Which side a participant fights on, in two camps and the neutral rest */
export type Camp = 'friend' | 'foe' | 'neutral';
export const campOf = (side: EncounterSide): Camp => (side === 'players' || side === 'allies' ? 'friend' : side === 'enemies' ? 'foe' : 'neutral');
