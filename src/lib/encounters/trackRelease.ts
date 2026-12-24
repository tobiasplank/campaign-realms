/**
 * Whether pursuits on the distance track can be started (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phases
 * 2 to 4). Only in development until the view of phase 4 shows them: online
 * pages already read such a pursuit, but none of them sends one. Phase 4
 * removes this file.
 */
export const TRACK_SHOWN: boolean = import.meta.env.DEV;
