/**
 * What the state of a running encounter holds (phase P5d; split from state.ts,
 * fix plan documentation/20261223_audit_2a_fixplan.md, S9): combatants,
 * attacks, turns, effects to book, pauses and who may do what.
 */
import type { Complication, Hurdle, Way } from './complicationEvents';
import type { Faction, FactionRelation, RelationEntry } from './factions';
import type { Difficulty } from './difficulty';
import type { Camp, EncounterSide, Slide } from './prepared';
import type { ChaseValues, PursuitMove, PursuitQuarry } from './pursuit';
import type { RoundRules } from './pursuitRules';
import type { ToggleCondition } from '../play/conditions';
import type { ActionPaid } from '../play/paid';
import type { ActAction } from '../play/standardActions';
import type { Ability, CreatureType } from '../srd/schema';
import type { ActionCost, AttackMode, AttackOption, AttackOutcome, CombatantImage, CombatantKind, EncounterResult, HealthState, HitPoints, PcHitPoints, ReservedCombatant, ResourceEntry, Revealed, RewardPlan, RolledDice, GrabAbility, GrabWay, PlaceEntry, PlannedPursuit, RunnerFate, SightEntry, SprintCost, Surroundings } from './events';

/** A faction of the fight; `hidden` ones only DM roles know */
export interface FightFaction extends Faction {
  hidden: boolean;
}

/** A change of the factions during the fight, for the log; `secret` ones only DM roles read */
export type FactionMark = { seq: number; secret: boolean } & ({ kind: 'relation'; a: string; b: string; relation: FactionRelation } | { kind: 'reveal'; faction: string });

/** What a player character's owner reported: the values and the last event booked into them */
export interface PcReport {
  applied: number;
  pc: PcHitPoints;
  /** The changes booked into them, as they stood then; null when one was corrected before the report came */
  effects: readonly PcEffect[] | null;
}

/** A secret reinforcement: its values for DM roles, and how it joins for everyone (arrivals.ts) */
export interface Reserve {
  join: ReservedCombatant;
  item: Combatant & { arrives: number | null };
}

export interface Combatant {
  pid: string;
  name: string;
  /** The base: loot, Experience Points and defaults */
  side: EncounterSide;
  /** Where it stands to the players now: its faction's relation to theirs, or its side */
  camp: Camp;
  /** Null in fights without factions, and for players while its faction is hidden */
  faction: FightFaction | null;
  kind: CombatantKind;
  characterId?: string;
  surprised: boolean;
  initiative: number | null;
  initMod: number;
  /** Dice of the initiative roll (two when surprised) */
  dice: number[];
  health: HealthState;
  revealed: Revealed | null;
  /** DM roles only (scope gm) */
  stats: { ac: number | null; hpMax: number | null } | null;
  /** DM roles only: tracked hit points of monsters and NPCs (phase P6a) */
  hp: HitPoints | null;
  /** Player characters: hit points the owner's browser last reported (phase P6b) */
  pc: PcHitPoints | null;
  /** Player characters: every report that says how far it was booked, for what is shown meanwhile (shownHitPoints.ts) */
  reports: readonly PcReport[];
  /** Only in what `shownState` gives: `pc` holds the changes not booked yet, this the report the rules go by */
  booked?: PcHitPoints | null;
  /** Player characters: changes by DM roles the owner's browser hasn't confirmed yet */
  pendingHp: number;
  /** Player characters: the last event the owner's browser said it booked */
  reported: number;
  /** Player characters: the fight was resumed and the owner's browser hasn't reported since; `pc` still shows the values from before the pause */
  awaiting: boolean;
  /** Player characters: event of a DM role's `pcset` the owner's browser hasn't booked yet (S4); its values show in `pc` meanwhile */
  setPending: number | null;
  /** DM roles only: attacks from the stat block (phase P6c) */
  attacks: AttackOption[];
  /** DM roles only: Constitution save bonus from the stat block (phase P6d) */
  conSave: number | null;
  /** DM roles only: save bonuses of the stat block (phase E5) */
  saves: Partial<Record<Ability, number>>;
  /** DM roles only: the attack names of the stat block's Multiattack */
  multi: string[];
  /** DM roles only: the NPC behind the combatant */
  npcId: string | null;
  /** DM roles only: the stat block behind a monster (`srd:<slug>`, `creature:<id>`) */
  source: string | null;
  /** DM roles only: limited abilities with their spent uses */
  resources: TrackedResource[];
  conditions: ToggleCondition[];
  concentrating: boolean;
  /**
   * Concentration came back because the damage that ended it was taken back
   * (S4): `at` the taking back, `since` the end; DM roles check the spell's
   * effects changed between them
   */
  concBack: { at: number; since: number } | null;
  /** Player characters: gave up the fight (phase E4) */
  gaveUp: boolean;
  /** Escaped from a pursuit: no longer in the fight, without being defeated */
  away: boolean;
  /** On the way: the round it comes into the fight with; null for everyone else */
  arrives: number | null;
  /** It has been in the fight; false for one that was only announced so far */
  there: boolean;
  /** The round it had its turn in although its place in the order is still to come: it ran with others, or came back with a new roll; 0 without one */
  acted: number;
  /** What a player's character wants before the first turn (lobby); null without a wish */
  wish: 'fight' | 'flee' | null;
  /** DCs of Constitution saves the combatant still owes after damage */
  concChecks: number[];
  /** Order of joining, for ties */
  joined: number;
  /** DM roles only: what the combatant brings to a pursuit (phase E6) */
  chase: ChaseValues | null;
  /** Public picture of monsters and NPCs (G1); player characters use their card */
  image: CombatantImage | null;
  /**
   * What the combatant used since its turn started (G5): the action and Bonus
   * Action of the turn, the Reaction until its next turn. Shown, not enforced:
   * features such as Action Surge grant more.
   */
  spent: ActionCost[];
  /** Took the Dodge action; lasts until its next turn starts (S2) */
  dodging: boolean;
  /** Hidden from players until a DM role unveils it (G7); DM roles know name and picture from the stats */
  hidden: boolean;
  /** Hidden opponents whose kind players may know: the creature type ("Unknown undead") */
  creatureType: CreatureType | null;
}

/** A move in a pursuit round (phase E6) */
export interface PursuitMoveRecord {
  seq: number;
  pid: string;
  move: PursuitMove;
  natural: number;
  total: number;
  perception?: number;
  /** Player characters: Speed after Exhaustion */
  speed?: number;
  /** The strain save of the round, when it was due */
  strain?: { total: number; dc: number; failed: boolean };
}

export type PursuitOutcome = 'escaped' | 'caught';

/** A running pursuit (phase E6, house rule) */
export interface PursuitState {
  quarry: PursuitQuarry;
  lead: number;
  strainFrom: number;
  round: number;
  /** Moves of the current round */
  moves: PursuitMoveRecord[];
  /** Moves of the round before, for the log */
  last: PursuitMoveRecord[];
  /** DC the pursuers must reach this round, set by an obstacle */
  obstacle: number | null;
  outcome: PursuitOutcome | null;
  /** Exhaustion levels gained in the pursuit by combatant */
  exhaustion: Record<string, number>;
  /** Lead after each round, starting with the opening lead */
  history: number[];
}

/** Someone on the distance track of a pursuit (plan 20261221/05, phase 2) */
export interface TrackRunner {
  pid: string;
  /** Feet along the track; larger is further ahead */
  position: number;
  /** Speed without Exhaustion */
  speed: number;
  /** Free sprints, and all sprints so far */
  breath: number;
  sprints: number;
  /** Exhaustion before the pursuit, and what the pursuit added */
  before: number;
  gained: number;
  /** The round of the fight it last ran in; 0 before the first run */
  ran: number;
  /** The round of the fight it last ran in on another creature's turn (creatures that run together); its own turn is skipped then */
  led: number;
  /** Out of the pursuit since this round of the fight, and why */
  out: number | null;
  fate: RunnerFate | null;
}

/** A run that counted, for the log */
export interface RunRecord {
  seq: number;
  pid: string;
  round: number;
  /** Gained on the track */
  feet: number;
  sprint: SprintCost | null;
  push: { total: number; dc: number; success: boolean } | null;
  strain: { total: number; dc: number; failed: boolean } | null;
  /** Where it began */
  from: number;
  past: PastRecord[];
  /** Feet lost at what stood in the way */
  lost: number;
}

/** How a run got past something in its way */
export interface PastRecord {
  hurdle: Hurdle;
  way: Way;
  total: number;
  success: boolean;
  /** Damage of a failure */
  harm?: number;
}

/** An own way past, one per combatant and round */
export interface TrackIdea {
  seq: number;
  pid: string;
  text: string;
  /** Null while a DM role hasn't said */
  answer: Way | 'free' | 'no' | null;
}

/** What stands in the way of a round; without an entry the way is free */
export interface ComplicationState {
  round: number;
  die: number | null;
  entry: Complication | null;
  ideas: TrackIdea[];
}

export interface TrackPursuit {
  id: string;
  quarry: string[];
  pursuers: string[];
}

/** The pursuits of a fight on their shared track */
export interface TrackState {
  rules: RoundRules;
  /** The first round of the fight that is a round of the pursuit */
  since: number;
  runners: TrackRunner[];
  pursuits: TrackPursuit[];
  runs: RunRecord[];
  /** Null without a table of complications */
  surroundings: Surroundings | null;
  /** The closing step of the round, while it runs (phase 5) */
  closing: ClosingState | null;
  complication: ComplicationState | null;
  /** Entries of the default tables that already came */
  used: string[];
  /** What quarries threw behind them; `at`: where */
  thrown: { seq: number; by: string; round: number; at: number }[];
}

/** A quarry out of sight and its attempt to get away */
export interface SlipTry extends SightEntry {
  /** Its roll; `seq`: the event it came with */
  slip: { seq: number; mode: AttackMode; natural: number; total: number } | null;
  /** `rolled`: waits for a DM role's browser to compare it */
  outcome: 'open' | 'rolled' | 'escaped' | 'seen';
}

/** After everyone's turn: who could be out of sight? */
export interface ClosingState {
  /** Event that began it; a second pursuit may end the same round again */
  seq: number;
  round: number;
  /** The die for what gets in the way of the next round; when it is `hidden` only DM roles have it, once one of their browsers has rolled */
  die?: number;
  hidden?: true;
  tries: SlipTry[];
}

/** How a pursuit ended for someone; `round` of the encounter when its run ended (reports stored before 2026-12-26 count from the start of the pursuit), null as fate while it still ran */
export interface ChaseEnd {
  pid: string;
  side: 'quarry' | 'pursuer';
  fate: RunnerFate | null;
  round?: number;
  /** Who hunted a quarry that was caught; several pursuits may run at once */
  by?: string[];
}

/** What happened in the pursuits of a fight, for the log and the end screen; it stays when the track is gone */
export type ChaseMark = { seq: number } & (
  | { kind: 'start'; quarry: string[]; pursuers: string[]; nearest: number }
  | { kind: 'run'; run: RunRecord }
  /** A DM role changed someone by hand; `feet`: how far it was moved */
  | { kind: 'place'; pid: string; feet: number; fate?: PlaceEntry['fate']; role?: PlaceEntry['role'] }
  | { kind: 'fate'; pid: string; fate: RunnerFate }
  | { kind: 'slip'; pid: string; mode: AttackMode; total: number }
  | { kind: 'seen'; pid: string }
  /** `fights`: quarries that fought on, so nothing is said about their flight */
  /** `rounds`: how long it took; `round`: the round of the encounter it ended in, missing in reports stored before 2026-12-26 */
  | { kind: 'end'; rounds: number; round?: number; runners: ChaseEnd[]; fights?: string[] }
  /** Came back into the fight later: its end no longer says how it came out of the fight */
  | { kind: 'back'; pid: string }
  | { kind: 'complication'; round: number; entry: Complication }
  | { kind: 'obstruct'; pid: string }
);

/** A Grapple or a Shove (plan 20261221/05, phase 4) */
export interface GrabRecord {
  seq: number;
  pid: string;
  target: string;
  way: GrabWay;
  dc: number;
  /** Part of a Dash in a pursuit */
  run: boolean;
  /** How the target rolls its save by the rules of a pursuit */
  mode: AttackMode;
  round: number;
  save: { ability: GrabAbility; natural: number; total: number } | null;
  outcome: 'pending' | 'success' | 'resisted' | 'void';
  /** The save that knocked the target prone; null when it already lay there */
  laid: number | null;
  /** The target was Grappled without anyone here holding it */
  grappledBefore: boolean;
  /** The hold of the same grabber this one took the place of */
  replaced: Hold | null;
}

/** Someone holds someone: the target is Grappled */
export interface Hold {
  /** The save that failed, and the grab it answered */
  seq: number;
  grab: number;
  by: string;
  target: string;
  /** What the target must reach to tear loose */
  dc: number;
  /** The round of the fight it began in */
  round: number;
}

/** Someone held tried to tear loose */
export interface BreakRecord {
  seq: number;
  pid: string;
  by: string;
  dc: number;
  total: number;
  success: boolean;
}

/** An attack and how it was resolved (phase P6c) */
export interface AttackRecord {
  seq: number;
  pid: string;
  target: string;
  name: string;
  natural: number;
  total: number;
  critical: boolean;
  /** Rolled damage */
  damage: number;
  outcome: AttackOutcome | 'pending';
  /** Damage the outcome applied (healing for effects that heal) */
  applied: number;
  /** 'attack': rolled against the armor class; 'save': the target saves; 'effect': no roll (phase E5) */
  kind: 'attack' | 'save' | 'effect';
  /** Effects: heals instead of damaging */
  heals?: boolean;
  /** Save actions: the save the target owes and, once rolled, its result */
  save?: { ability: Ability; dc: number; half: boolean; total: number | null; natural: number | null };
  /** Condition on a failed save */
  condition?: ToggleCondition;
  /** A spell's slot level */
  level?: number;
  /** Attacks: the d20s and how they were rolled, for the result card (G4) */
  dice?: number[];
  mode?: AttackMode;
  /** Attacks of player characters: the damage formula still to roll after the hit (G4) */
  later?: string;
  /** The damage came with its own roll after the hit */
  rolledLater?: true;
  /** Homebrew re-rolls of the counting d20 (M9): whose trait, the d20 before and after, and which one counts */
  rerolls?: RerollRecord[];
  /** A ranged attack (S3: the log's symbol) */
  ranged?: true;
  /** One more target of the attack before it, in the same action (S3) */
  more?: true;
  /** The run past the attacker it answers */
  run?: number;
  /** A DM role changed a decided result (S3): what it was before the first correction */
  original?: { outcome: AttackOutcome; applied: number };
  /** Its author took the action back (S1) */
  withdrawn?: true;
}

/** An effect without a target (G5: a creature's Parry, a spell that only starts concentration), for the log */
export interface SelfEffectRecord {
  seq: number;
  pid: string;
  name: string;
}

/** An action a combatant took (S1): what its author may take back */
export interface ActionMark {
  /** First event of the action */
  seq: number;
  /** Every event of the action (one attack with more targets is one action) */
  events: number[];
  pid: string;
  /** Sent by a DM role (DM roles correct through the log instead) */
  byDm: boolean;
  cost: ActionCost;
  /** What the owner's play state spent on it */
  paid?: ActionPaid;
  withdrawn?: true;
}

/** A free roll from the dice tray (S3) */
export interface RollRecord {
  seq: number;
  /** The combatant who rolled, when one did */
  pid?: string;
  label: string;
  roll: RolledDice;
  total: number;
  /** A DM role's hidden roll (`gm` scope) */
  hidden: boolean;
  /** Rolled by a DM role */
  byDm: boolean;
}

/** The start of a turn (S3: the log groups by round and turn) */
export interface TurnMark {
  seq: number;
  pid: string;
  round: number;
}

export interface RerollRecord {
  pid: string;
  old: number;
  die: number;
  /** `open`: the player still picks which die counts */
  keep: 'new' | 'old' | 'open';
}

/** A standard action a combatant took (S2) */
export interface ActRecord {
  seq: number;
  pid: string;
  action: ActAction;
  target?: string;
  cost: ActionCost;
}

/** A change to hit points or conditions, of player characters and NPCs alike */
type HpEffect =
  | { seq: number; pid: string; change: 'damage' | 'heal' | 'temp'; amount: number; critical: boolean }
  | { seq: number; pid: string; change: 'condition'; condition: ToggleCondition; on: boolean }
  /** One more Exhaustion level (failed strain save in a pursuit); `chased`: from the distance track, gone after any rest */
  | { seq: number; pid: string; change: 'exhaustion'; chased?: true };

/**
 * A change to a player character the owner's browser books (phase P6b,
 * P6c, S4). The owner's browser derives the hit points from all of them in
 * order (`pcTrack`), so a change can be corrected later: an attack's damage
 * or healing is one effect per target at the attack's position whose amount
 * follows every correction; `rev` is the last event that changed it,
 * `voided` takes it back (`pcundo`).
 */
export type PcEffect = (
  | HpEffect
  /** A DM role corrects a death (S0, B1): hit points afterwards, Exhaustion 6 lowered on request */
  | { seq: number; pid: string; change: 'revive'; amount: number; lower: boolean }
  | { seq: number; pid: string; change: 'deathsave'; die: number }
  /** Hit points a DM role set (S4) */
  | { seq: number; pid: string; change: 'set'; hp: number; temp?: number; deathSaves?: { successes: number; failures: number }; lower: boolean }
) & {
  /** The event it came to be with: the damage roll for damage rolled later. What came to be before a pause is final */
  born: number;
  rev: number;
  voided?: true;
  /** The effect of an attack, a save action or an effect: corrected through `resolve`, never `pcundo` */
  attack?: true;
};

/** The same for a character alone, however often it joined the fight */
export type OwnEffect = PcEffect extends infer E ? (E extends unknown ? Omit<E, 'pid'> : never) : never;

/** A change to an NPC's hit points or conditions a DM role's browser books into the NPC's play state */
export type NpcEffect =
  | HpEffect
  /** Spent uses of a limited ability, as they are now */
  | { seq: number; pid: string; change: 'spent'; key: string; spent: number };

/** Changes DM roles may take back with `pcundo`: their own hit point changes and death save rolls */
export const undoablePcEffect = (effect: PcEffect): boolean =>
  !effect.attack && !effect.voided && (effect.change === 'damage' || effect.change === 'heal' || effect.change === 'temp' || effect.change === 'revive' || effect.change === 'set' || effect.change === 'deathsave');

/** A condition switched on a combatant, for the concentration notice (S4) */
export interface ConditionMark {
  seq: number;
  pid: string;
  condition: ToggleCondition;
  on: boolean;
}

/** A limited ability in the encounter; `due` asks for the Recharge roll of this turn */
export interface TrackedResource extends ResourceEntry {
  spent: number;
  due: boolean;
}

/** A character's hit points before a pause and in the owner's first report after it (null until then) */
export interface PauseChange {
  pid: string;
  before: PcHitPoints | null;
  after: PcHitPoints | null;
}

/** A pause of the fight that is over: it lies between the events up to `seq` and the later ones */
export interface PauseRecord {
  seq: number;
  pausedAt: string;
  resumedAt: string | null;
  changes: PauseChange[];
  /** Who was concentrating: their spells may have run out meanwhile */
  concentrating: string[];
}

export interface EncounterState {
  title: string;
  round: number;
  /** Whose turn it is; null before the first turn */
  turn: string | null;
  /** What DM roles chose in the lobby: everyone rolls initiative for it; null while the lobby is open */
  lobbyMode: 'fight' | 'pursuit' | null;
  /** Event number that started the current turn (results since then show on the target cards) */
  turnSeq: number;
  combatants: Combatant[];
  ended: boolean;
  /** How the fight ended, when the DM chose it */
  result: EncounterResult | null;
  /** Experience Points the ending DM's browser counted (end screen, plan G7) */
  xp: number | null;
  notes: string | null;
  /** DM roles only: the prepared pursuit */
  planned: PlannedPursuit | null;
  /** DM roles only: the kind of place the fight happens at */
  ground: Surroundings | null;
  /** Lobby text for everyone (phase E3) */
  brief: { description?: string; place?: string; difficulty?: Difficulty } | null;
  /** Presentation for everyone (phase E3) */
  slides: Slide[];
  /** DM roles only: planned loot and XP (phase E2) */
  reward: RewardPlan | null;
  /** Numbers of the events that took effect, in order */
  accepted: number[];
  attacks: AttackRecord[];
  /** Standard actions other than Attack and Magic (S2) */
  acts: ActRecord[];
  /** Effects without a target (G5) */
  selfEffects: SelfEffectRecord[];
  /** Every turn's start, in order (S3) */
  turns: TurnMark[];
  /** Free rolls from the dice tray, hidden ones for DM roles only (S3) */
  rolls: RollRecord[];
  /** Attacks, save actions, effects and standard actions, in order (S1: taking back the own last action) */
  actionMarks: ActionMark[];
  pcEffects: PcEffect[];
  /**
   * Player characters DM roles took out of the fight, where what happened to them before still counts (`leave.owed`):
   * a corrected attack changes their sheet as well, and their owner reports what it booked
   */
  left: Combatant[];
  /** Conditions switched on and off, in order (S4: the concentration notice offers to switch them back) */
  conditionMarks: ConditionMark[];
  /** DM roles only: changes to NPCs (their id is in the DM-only stats) */
  npcEffects: NpcEffect[];
  /** A pursuit, while it runs and after its outcome until DM roles leave it (phase E6) */
  pursuit: PursuitState | null;
  /** The distance track, while pursuits run on it (plan 20261221/05, phase 2) */
  track: TrackState | null;
  chaseMarks: ChaseMark[];
  /**
   * DM roles only: reinforcements players don't know of. Never among the
   * combatants, so nothing that reads or changes those can tell of them
   */
  reserve: Reserve[];
  /** DM roles only: another round was set for these while another DM role announced them; everyone has yet to be told (arrivals.ts) */
  moved: { pid: string; round: number | null }[];
  /** Who came into the fight in a later round (arrivals.ts), for the log */
  arrivals: { seq: number; pid: string; round: number }[];
  grabs: GrabRecord[];
  /** Who holds whom now */
  holds: Hold[];
  breaks: BreakRecord[];
  /** The pauses the fight came back from, in order (plan 20261221_plan_next_stage/02, phase 4) */
  pauses: PauseRecord[];
  /** Empty when the fight goes by its sides alone */
  factions: FightFaction[];
  /** Relations a DM role set; the others follow from the sides (`relationOf`) */
  relations: RelationEntry[];
  factionMarks: FactionMark[];
}

/** Who may do what, as the server says */
export interface Roles {
  /** DM roles of the campaign */
  dmIds: ReadonlySet<string>;
  /** Owner of each player character */
  owners: ReadonlyMap<string, string>;
}

/**
 * A pause the server recorded: `seq` is the last event before it, the roles
 * are those at the moment of the pause. Events up to it keep the authority
 * their authors had then, so a fight stays readable when members leave,
 * characters change owners or a DM role ends meanwhile.
 */
export interface EncounterPause extends Roles {
  seq: number;
  pausedAt: string;
  /** Null while the fight is paused */
  resumedAt: string | null;
}

export interface Authority extends Roles {
  /** Pauses of the fight, in order; missing when it had none */
  pauses?: readonly EncounterPause[];
}

export const emptyState = (): EncounterState => ({ title: '', round: 0, turn: null, lobbyMode: null, turnSeq: 0, combatants: [], ended: false, result: null, xp: null, notes: null, planned: null, ground: null, brief: null, slides: [], reward: null, accepted: [], attacks: [], acts: [], selfEffects: [], turns: [], rolls: [], actionMarks: [], pcEffects: [], left: [], conditionMarks: [], npcEffects: [], pursuit: null, track: null, chaseMarks: [], reserve: [], moved: [], arrivals: [], grabs: [], holds: [], breaks: [], pauses: [], factions: [], relations: [], factionMarks: [] });
