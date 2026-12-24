/**
 * Sending Grapple and Shove, the saves against them and tearing loose (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4; SRD 5.2.1, Unarmed Strike and Grappling). What they do stands in
 * foldGrabs.ts. Exhaustion lowers every d20.
 */
import { cryptoRng, rollD20, type Rng } from '../play/dice';
import type { BreakEvent, GrabAbility, GrabEvent, GrabWay, PublicEvent } from './events';
import { exhaustionPenalty } from './pursuit';
import type { EncounterState, GrabRecord, Hold } from './stateTypes';

export const GRAB_ABILITIES: readonly GrabAbility[] = ['str', 'dex'];

export type GrabMods = Record<GrabAbility, number>;

/** What a creature adds to its save, after Exhaustion */
export const grabMods = (saves: Partial<GrabMods> | undefined, exhaustion: number): GrabMods => ({ str: (saves?.str ?? 0) - exhaustionPenalty(exhaustion), dex: (saves?.dex ?? 0) - exhaustionPenalty(exhaustion) });

export const betterAbility = (mods: GrabMods): GrabAbility => (mods.dex > mods.str ? 'dex' : 'str');

/** `run`: part of the Dash that just ended beside the quarry; outside the own turn a grab uses the Reaction */
export const grabEvent = (state: Pick<EncounterState, 'turn'>, pid: string, target: string, dc: number, way: GrabWay, run = false): GrabEvent => ({ t: 'grab', pid, target, dc, way, ...(run ? { run: true as const } : state.turn === pid ? {} : { cost: 'reaction' as const }) });

export const grabSave = (grab: Pick<GrabRecord, 'seq' | 'target' | 'mode'>, ability: GrabAbility, mods: GrabMods, rng: Rng = cryptoRng): PublicEvent => ({ t: 'save', act: grab.seq, pid: grab.target, mode: grab.mode, dice: rollD20(0, grab.mode, rng).rolls, mod: mods[ability], ability });

export const tearEvent = (hold: Pick<Hold, 'by' | 'target'>, mod: number, rng: Rng = cryptoRng): BreakEvent => ({ t: 'break', pid: hold.target, by: hold.by, mode: 'normal', dice: rollD20(0, 'normal', rng).rolls, mod });
