/**
 * Events of a pursuit on the distance track and of grabbing (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phases
 * 2 to 5): who hunts whom, runs, grabs and holds, escaping at the end of a
 * round, what DM roles change by hand and how it ends. The parsers stand in
 * pursuitParse.ts, what the events do in foldTrack.ts, foldGrabs.ts and
 * foldEscape.ts.
 */
import type { PastEntry } from './complicationEvents';
import type { AttackMode, ExtraCost } from './eventTypes';
import type { PursuitQuarry } from './pursuit';
import type { RoundRules } from './pursuitRules';

/** Where a pursuit runs: every kind of place has its table of complications (plan 20261221/05, section 5) */
export const SURROUNDINGS = ['town', 'market', 'village', 'outpost', 'indoors', 'forest', 'road', 'desert', 'snow', 'mountains', 'swamp', 'caves', 'coast'] as const;
export type Surroundings = (typeof SURROUNDINGS)[number];

/** What a prepared encounter says about its pursuit; `distance` in feet */
export interface PlannedPursuit {
  quarry: PursuitQuarry;
  distance?: number;
  surroundings?: Surroundings;
}

/** Who takes part in a pursuit, where it starts and what its body gives (plan 20261221/05, phase 2) */
export interface RunnerEntry {
  pid: string;
  /** Feet along the track; larger is further ahead */
  at: number;
  /** Speed without Exhaustion. Everyone sees the distances run (D17), so it is no secret, unlike the rest of a stat block */
  speed: number;
  /** Free sprints */
  breath: number;
  /** Exhaustion level before the pursuit */
  exhaustion?: number;
}

/**
 * DM roles start a pursuit on the distance track, or change who hunts whom
 * in the one with this `id`; all pursuits of a fight share the track.
 * `runners` places everyone who isn't on it yet. `rules`: the campaign's
 * numbers, taken along so that every reader derives the same.
 */
export interface PursuitEvent {
  t: 'pursuit';
  id: string;
  quarry: string[];
  pursuers: string[];
  runners: RunnerEntry[];
  rules: RoundRules;
  /** Missing: no table */
  surroundings?: Surroundings;
}

/** The Dash taken as the action, as a Bonus Action, or both */
export const SPRINT_COSTS = ['action', 'bonus', 'both'] as const;
export type SprintCost = (typeof SPRINT_COSTS)[number];

/** One combatant's run in its turn */
export interface RunEntry {
  pid: string;
  /** Feet run without the push */
  feet: number;
  sprint?: SprintCost;
  /** Athletics or Acrobatics to push the sprint */
  push?: { mode: AttackMode; dice: number[]; mod: number };
  /** The Constitution save, exactly when the sprint was beyond the free ones */
  con?: { mode: AttackMode; dice: number[]; mod: number };
  /** What stood in the way, each with its roll */
  past?: PastEntry[];
}

/** Runs of a round: a player's own character on its turn, or several creatures of a DM role */
export interface RunEvent {
  t: 'run';
  round: number;
  runs: RunEntry[];
}

export const PURSUITS_MAX = 4;
export const RUNS_MAX = 20;
export const POSITION_MAX = 100_000;

/** What grabbing is for: Grapple, or Shove away or to the ground (SRD 5.2.1, Unarmed Strike) */
export const GRAB_WAYS = ['hold', 'push', 'prone'] as const;
export type GrabWay = (typeof GRAB_WAYS)[number];

/**
 * A Grapple or a Shove: the target answers with a `save` event (`act` is
 * this event's number). It uses the action of the turn, or a Reaction
 * outside it. `run`: part of the Dash that just ended beside the quarry
 * (house rule of a pursuit), which costs nothing more.
 */
export interface GrabEvent {
  t: 'grab';
  pid: string;
  target: string;
  /** 8 + Strength modifier + Proficiency Bonus of whoever grabs */
  dc: number;
  way: GrabWay;
  run?: true;
  cost?: ExtraCost;
}

/** Someone held tries to tear loose: Athletics or Acrobatics against the hold's DC, as its action */
export interface BreakEvent {
  t: 'break';
  pid: string;
  /** Who holds */
  by: string;
  mode: AttackMode;
  dice: number[];
  mod: number;
}

/** What became of someone on the track; null while the run goes on */
export const RUNNER_FATES = ['breathless', 'escaped', 'caught', 'stopped'] as const;
export type RunnerFate = (typeof RUNNER_FATES)[number];

/** `gone`: off the track, the pursuit goes on without it */
export const PLACE_FATES = ['running', 'escaped', 'caught', 'stopped', 'gone'] as const;
export interface PlaceEntry {
  pid: string;
  /** Feet along the track */
  at?: number;
  fate?: (typeof PLACE_FATES)[number];
  role?: 'quarry' | 'pursuer';
}

/** DM roles change participants by hand: a teleport, an escape, a change of sides */
export interface PlaceEvent {
  t: 'place';
  places: PlaceEntry[];
}

/** `open`: still running when the pursuit ended */
export const END_FATES = ['escaped', 'caught', 'open'] as const;
/** DM roles end the pursuit: back to the fight. `fates`: what became of the quarry still running; whoever escaped is away from the fight */
export interface ChaseOffEvent {
  t: 'chaseoff';
  fates?: { pid: string; fate: (typeof END_FATES)[number] }[];
  /** The fight goes on in the same step: the `open` ones and the pursuers that still ran are in it, everyone else on the track stays out */
  fight?: true;
  /** Only with `fight`: new initiative, as short as it gets so everyone fits into one event */
  rolls?: InitiativeDie[];
  /** Only with `fight`: whoever fights on but gets there in a later round (arrivals.ts) */
  arrives?: LateRunner[];
}

/** Who comes later, and in which round */
export type LateRunner = [pid: string, round: number];

/** Who rolled, the d20 and the modifier */
export type InitiativeDie = [pid: string, die: number, mod: number];

/**
 * Everyone had their turn and someone could slip away: the closing step of
 * the round begins (phase 5), also when something gets in the way of the next one. Sent instead of the next round's first turn by
 * whoever ends the last one.
 */
export interface RoundEndEvent {
  t: 'roundend';
  round: number;
  /** The die for what gets in the way of the next round */
  die?: number;
  /** Instead of `die`: a DM role's browser rolls it in secret (`tabledie`) */
  hidden?: true;
}

/** The die a DM role's browser rolled in secret for the next round; `gm` scope only, the first one counts */
export interface TableDieEvent {
  t: 'tabledie';
  /** The round that ends */
  round: number;
  /** Always three digits (`005`): the campaign's storage use is visible to members, so the length must not tell the number */
  die: string;
}

/** Why DM roles suggest Advantage or Disadvantage on an escape attempt */
export const SIGHT_REASONS = { advantage: ['crowd', 'dark', 'fog', 'invisible'], disadvantage: ['light', 'noise', 'open', 'poisoned'] } as const;
export type SightReason = (typeof SIGHT_REASONS)[keyof typeof SIGHT_REASONS][number];

/** Out of sight: this quarry may roll Dexterity (Stealth) */
export interface SightEntry {
  pid: string;
  /** What DM roles suggest; the player chooses */
  mode: AttackMode;
  /** Only with Advantage or Disadvantage, and one that fits it */
  reason?: SightReason;
}

/** DM roles say who is out of sight; asking someone again takes the roll before back */
export interface SightEvent {
  t: 'sight';
  round: number;
  quarry: SightEntry[];
}

export interface SlipEntry {
  pid: string;
  mode: AttackMode;
  dice: number[];
  mod: number;
}

/** Stealth rolls to get away: a player's own character, or creatures of a DM role */
export interface SlipEvent {
  t: 'slip';
  round: number;
  rolls: SlipEntry[];
}

/** What became of the rolls, compared by a DM role's browser: passive Perception stays secret (`[EVT-4]`) */
export interface SlippedEvent {
  t: 'slipped';
  round: number;
  /** `roll`: event number of the compared roll, so a late comparison never counts for a newer one */
  results: { pid: string; roll: number; escaped: boolean }[];
}
