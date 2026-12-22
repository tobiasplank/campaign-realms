/**
 * State of a running encounter (phase P5d), derived from its events in
 * order. Pure; every reader computes the same state from the same events.
 *
 * Authority: DM roles may write every event. A player may only roll the
 * initiative of their own character (once) and end their own turn (the
 * next turn must be the one the order gives). Other events by players are
 * ignored, so a manipulated client can't change the fight.
 *
 * Order: initiative high to low; ties by initiative modifier, then by when
 * the combatant joined. An 'order' event by a DM role fixes the order of the
 * listed combatants; others (joined or rolled later) are placed by their
 * initiative among them. Combatants without initiative come last.
 */
import type { Difficulty } from './difficulty';
import { campOf, type EncounterSide, type Slide } from './prepared';
import { exhaustedSpeed, HIDE_FROM_LEAD, LEAD_MAX, leadChange, speedBonus, strainDc, type ChaseValues, type PursuitMove, type PursuitQuarry } from './pursuit';
import type { ToggleCondition } from '../play/conditions';
import type { ActionPaid } from '../play/paid';
import type { ActAction } from '../play/standardActions';
import type { Ability, CreatureType } from '../srd/schema';
import { applyHpChange, outcomeAmount, parseDamage, attackTotal, concentrationDc, damageTotal, isCritical, naturalOf, rolledTotal, type ActionCost, type AttackMode, type AttackOption, type AttackOutcome, type CombatantImage, type CombatantKind, type DmEvent, type EncounterEvent, type ExtraCost, type HealthState, type HitPoints, type PcHitPoints, type PublicEvent, type RolledDice, type ResourceEntry, type Revealed, type RewardPlan, type EncounterResult } from './events';

export interface Combatant {
  pid: string;
  name: string;
  side: EncounterSide;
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
  /** A player character that wants to flee before the first turn (lobby, plan 20261220 phase 8) */
  flees: boolean;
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
  keep: 'new' | 'old';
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
  /** One more Exhaustion level (failed strain save in a pursuit) */
  | { seq: number; pid: string; change: 'exhaustion' };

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
  /** Event number that started the current turn (results since then show on the target cards) */
  turnSeq: number;
  combatants: Combatant[];
  ended: boolean;
  /** How the fight ended, when the DM chose it */
  result: EncounterResult | null;
  /** Experience Points the ending DM's browser counted (end screen, plan G7) */
  xp: number | null;
  notes: string | null;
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
  /** Conditions switched on and off, in order (S4: the concentration notice offers to switch them back) */
  conditionMarks: ConditionMark[];
  /** DM roles only: changes to NPCs (their id is in the DM-only stats) */
  npcEffects: NpcEffect[];
  /** A pursuit, while it runs and after its outcome until DM roles leave it (phase E6) */
  pursuit: PursuitState | null;
  /** The pauses the fight came back from, in order (plan 20261221_plan_next_stage/02, phase 4) */
  pauses: PauseRecord[];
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

/** Conditions that end concentration (they include Incapacitated) */
const INCAPACITATING = new Set<ToggleCondition>(['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious']);

export const emptyState = (): EncounterState => ({ title: '', round: 0, turn: null, turnSeq: 0, combatants: [], ended: false, result: null, xp: null, notes: null, brief: null, slides: [], reward: null, accepted: [], attacks: [], acts: [], selfEffects: [], turns: [], rolls: [], actionMarks: [], pcEffects: [], conditionMarks: [], npcEffects: [], pursuit: null, pauses: [] });

const byInitiative = (a: Combatant, b: Combatant): number => {
  if (a.initiative === null || b.initiative === null) return a.initiative === null ? (b.initiative === null ? a.joined - b.joined : 1) : -1;
  return b.initiative - a.initiative || b.initMod - a.initMod || a.joined - b.joined;
};

/** Combatants in turn order */
export function turnOrder(combatants: readonly Combatant[], fixed: readonly string[]): Combatant[] {
  const sorted = [...combatants].sort(byInitiative);
  const pinned = fixed.map((pid) => combatants.find((item) => item.pid === pid)).filter((item): item is Combatant => item !== undefined && item.initiative !== null);
  if (pinned.length === 0) return sorted;
  const pinnedSet = new Set(pinned.map((item) => item.pid));
  const result = [...pinned];
  for (const item of sorted) {
    if (pinnedSet.has(item.pid)) continue;
    if (item.initiative === null) {
      result.push(item);
      continue;
    }
    // Before the first ranked combatant that would come after it
    const index = result.findIndex((other) => other.initiative === null || byInitiative(item, other) < 0);
    result.splice(index === -1 ? result.length : index, 0, item);
  }
  return result;
}

/** Who acts after `pid`, and in which round; the first in order when nobody acted yet */
export function nextTurn(state: EncounterState): { pid: string; round: number } | null {
  const ready = state.combatants.filter((item) => item.initiative !== null);
  if (ready.length === 0) return null;
  const index = state.turn ? ready.findIndex((item) => item.pid === state.turn) : -1;
  if (index === -1) return { pid: ready[0].pid, round: Math.max(1, state.round) };
  const next = index + 1 < ready.length ? ready[index + 1] : ready[0];
  return { pid: next.pid, round: index + 1 < ready.length ? state.round : state.round + 1 };
}

/**
 * The reader's combatant whose turn comes next while someone else acts
 * ("You're next", S7); null before the fight, while it ended, in a pursuit
 * or when the reader acts now or not next
 */
export function upNext(state: EncounterState, own: (item: Combatant) => boolean): Combatant | null {
  if (state.ended || state.turn === null || state.pursuit) return null;
  const current = state.combatants.find((item) => item.pid === state.turn);
  if (!current || own(current)) return null;
  const next = nextTurn(state);
  const item = next ? state.combatants.find((candidate) => candidate.pid === next.pid) : undefined;
  return item && own(item) && !item.gaveUp && !item.pc?.dead ? item : null;
}

/** The last event before the latest pause; 0 when the fight had none */
export const lastPause = (state: Pick<EncounterState, 'pauses'>): number => state.pauses.at(-1)?.seq ?? 0;

/**
 * The last action of the reader's own characters that may still be taken
 * back (S1): sent by the owner (not a DM role), taken in the turn that still
 * runs, and not corrected by a DM role since
 */
export function lastAction(state: EncounterState, own: (item: Combatant) => boolean): ActionMark | null {
  if (state.ended || state.turn === null) return null;
  const mark = state.actionMarks.findLast((entry) => {
    if (entry.withdrawn || entry.byDm) return false;
    const item = state.combatants.find((candidate) => candidate.pid === entry.pid);
    return !!item && own(item);
  });
  if (!mark || mark.seq <= Math.max(state.turnSeq, lastPause(state))) return null;
  return state.attacks.some((record) => mark.events.includes(record.seq) && record.original) ? null : mark;
}

/** Folds the events (sorted by seq) into the state */
export function deriveState(events: readonly EncounterEvent[], authority: Authority): EncounterState {
  const state = emptyState();
  let fixed: string[] = [];
  let joined = 0;
  const find = (pid: string) => state.combatants.find((item) => item.pid === pid);
  // The one effect of each attack on a player character, by `<attack>:<target>` (S4)
  const attackEffects = new Map<string, PcEffect>();
  // Concentration checks owed with the damage that asked for them, how concentration ended, the last damage taken (S4)
  const checkSources = new Map<string, { dc: number; source: number }[]>();
  const lost = new Map<string, { seq: number; source: number | null }>();
  const lastHit = new Map<string, number>();
  // The event that started each combatant's concentration (S1: taking it back ends it)
  const concStart = new Map<string, number>();
  let current = 0;
  const pauses = [...(authority.pauses ?? [])].sort((a, b) => a.seq - b.seq);
  let passed = 0;
  let acting: Roles = pauses[0] ?? authority;
  const reorder = () => {
    state.combatants = turnOrder(state.combatants, fixed);
  };

  for (const entry of [...events].sort((a, b) => a.seq - b.seq)) {
    if (state.ended) break;
    while (passed < pauses.length && pauses[passed].seq < entry.seq) resume(pauses[passed]);
    current = entry.seq;
    const isDm = entry.authorId !== null && acting.dmIds.has(entry.authorId);
    if (entry.scope === 'gm') {
      if (isDm) {
        applyDm(entry.event as DmEvent, entry.seq);
        state.accepted.push(entry.seq);
      }
      continue;
    }
    const event = entry.event as PublicEvent;
    if (!isDm && !playerMayApply(event, entry.authorId)) continue;
    if (event.t === 'resolve' && !resolvable(event.attack, event.target, event.override === true)) continue;
    if (event.t === 'attack' && (!find(event.pid) || !find(event.target))) continue;
    if ((event.t === 'saveact' || event.t === 'effect') && !find(event.pid)) continue;
    if (event.t === 'act' && (!find(event.pid) || (event.target !== undefined && !find(event.target)))) continue;
    if (event.t === 'roll' && event.pid !== undefined && !find(event.pid)) continue;
    if (event.t === 'save' && !owedSave(event.act, event.pid)) continue;
    if (event.t === 'dmg' && !damageOwed(event.attack, event.target, event.damage)) continue;
    if (event.t === 'reroll' && !rerollOpen(event.attack, event.target, event.pid)) continue;
    if (event.t === 'pcundo' && !state.pcEffects.some((effect) => effect.seq === event.event && effect.born > lastPause(state) && undoablePcEffect(effect))) continue;
    if (event.t === 'pcset' && find(event.pid)?.kind !== 'pc') continue;
    if (event.t === 'withdraw' && !withdrawable(event.event, entry.authorId)) continue;
    state.accepted.push(entry.seq);
    if (event.t === 'attack' || event.t === 'saveact' || event.t === 'effect' || event.t === 'act') {
      const used = spend(event.pid, event.cost);
      const last = state.actionMarks.findLast((mark) => mark.pid === event.pid);
      if (event.t === 'attack' && event.more && last && !last.withdrawn) last.events.push(entry.seq);
      else if (used) state.actionMarks.push({ seq: entry.seq, events: [entry.seq], pid: event.pid, byDm: isDm, cost: used, ...(event.t !== 'act' && event.paid ? { paid: event.paid } : {}) });
    }
    switch (event.t) {
      case 'start':
        state.title = event.title;
        break;
      case 'brief': {
        const { t: _t, ...brief } = event;
        state.brief = brief;
        break;
      }
      case 'story':
        state.slides = event.slides;
        break;
      case 'join':
        for (const item of event.combatants) {
          if (find(item.pid)) continue;
          state.combatants.push({
            pid: item.pid,
            name: item.name,
            side: item.side,
            kind: item.kind,
            ...(item.characterId ? { characterId: item.characterId } : {}),
            surprised: item.surprised === true,
            initiative: null,
            initMod: 0,
            dice: [],
            health: 'unhurt',
            revealed: null,
            stats: null,
            hp: null,
            pc: null,
            pendingHp: 0,
            reported: 0,
            awaiting: false,
            setPending: null,
            attacks: [],
            conSave: null,
            saves: {},
            multi: [],
            npcId: null,
            source: null,
            resources: [],
            conditions: [],
            concentrating: false,
            concBack: null,
            gaveUp: false,
            flees: false,
            concChecks: [],
            joined: joined++,
            chase: null,
            image: item.image ?? null,
            spent: [],
            hidden: item.hidden === true,
            creatureType: item.creatureType ?? null,
            dodging: false,
          });
        }
        reorder();
        break;
      case 'unveil': {
        const item = find(event.pid);
        if (item?.hidden) {
          item.hidden = false;
          item.creatureType = null;
          item.name = event.name;
          item.image = event.image ?? null;
        }
        break;
      }
      case 'look': {
        const item = find(event.pid);
        if (item && !item.characterId) item.image = event.image;
        break;
      }
      case 'leave':
        if (state.turn === event.pid) {
          // The turn passes on before the combatant leaves
          const next = nextTurn(state);
          state.turn = next && next.pid !== event.pid ? next.pid : null;
          if (next && next.pid !== event.pid) {
            state.round = next.round;
            startTurn(next.pid, entry.seq);
          }
        }
        state.combatants = state.combatants.filter((item) => item.pid !== event.pid);
        fixed = fixed.filter((pid) => pid !== event.pid);
        break;
      case 'init':
      case 'inits':
        for (const roll of event.t === 'init' ? [event] : event.rolls) {
          const item = find(roll.pid);
          if (!item) continue;
          item.initiative = roll.value;
          item.initMod = roll.mod;
          item.dice = roll.dice;
        }
        reorder();
        break;
      case 'order':
        fixed = event.pids.filter((pid) => find(pid));
        reorder();
        break;
      case 'turn':
        if (find(event.pid)) {
          state.turn = event.pid;
          state.turnSeq = entry.seq;
          state.round = event.round;
          startTurn(event.pid, entry.seq);
        }
        break;
      case 'health': {
        const item = find(event.pid);
        if (item) item.health = event.state;
        break;
      }
      case 'reveal': {
        const item = find(event.pid);
        if (item) item.revealed = { ac: event.ac, hp: event.hp, hpMax: event.hpMax };
        break;
      }
      case 'hide': {
        const item = find(event.pid);
        if (item) item.revealed = null;
        break;
      }
      case 'pchp': {
        const item = find(event.pid);
        if (item?.kind === 'pc') {
          item.pendingHp++;
          state.pcEffects.push(
            event.change === 'revive'
              ? { seq: entry.seq, pid: item.pid, change: 'revive', amount: event.amount, lower: event.lower === true, born: entry.seq, rev: entry.seq }
              : { seq: entry.seq, pid: item.pid, change: event.change, amount: event.amount, critical: event.critical === true, born: entry.seq, rev: entry.seq },
          );
          if (event.change === 'damage') damaged(item, event.amount, entry.seq);
        }
        break;
      }
      case 'pcset': {
        const item = find(event.pid)!;
        item.pendingHp++;
        item.setPending = entry.seq;
        state.pcEffects.push({ seq: entry.seq, pid: item.pid, change: 'set', hp: event.hp, ...(event.temp !== undefined ? { temp: event.temp } : {}), ...(event.deathSaves ? { deathSaves: event.deathSaves } : {}), lower: event.lower === true, born: entry.seq, rev: entry.seq });
        // Everyone sees the DM's values at once; the owner's report wins again once it booked them
        const before = item.pc;
        const hpMax = Math.max(before?.hpMax ?? 1, event.hp, 1);
        const deathSaves = event.deathSaves ?? (event.hp > 0 ? { successes: 0, failures: 0 } : (before?.deathSaves ?? { successes: 0, failures: 0 }));
        const dead = event.hp === 0 && deathSaves.failures >= 3;
        item.pc = {
          hp: event.hp,
          hpMax,
          temp: event.temp ?? before?.temp ?? 0,
          dying: event.hp === 0 && !dead && deathSaves.successes < 3,
          dead,
          conditions: before?.conditions ?? item.conditions,
          deathSaves,
        };
        if (event.hp === 0) endConcentration(item, lastHit.get(item.pid) ?? null);
        break;
      }
      case 'pcundo': {
        for (const effect of state.pcEffects) {
          if (effect.seq !== event.event || !undoablePcEffect(effect)) continue;
          effect.voided = true;
          effect.rev = entry.seq;
          const item = find(effect.pid);
          if (!item) continue;
          item.pendingHp++;
          if (effect.change === 'damage') retract(item, effect.seq);
          if (effect.change === 'set' && item.setPending === effect.seq) item.setPending = null;
        }
        break;
      }
      case 'withdraw':
        withdraw(state.actionMarks.find((mark) => mark.seq === event.event)!, entry.seq);
        break;
      case 'cond': {
        const item = find(event.pid);
        if (item) setCondition(item, event.condition, event.on, entry.seq);
        break;
      }
      case 'conc': {
        const item = find(event.pid);
        if (!item) break;
        if (event.on) {
          item.concentrating = true;
          item.concBack = null;
          lost.delete(item.pid);
        } else endConcentration(item);
        break;
      }
      case 'concsave': {
        const item = find(event.pid);
        if (!item) break;
        const index = item.concChecks.indexOf(event.dc);
        if (index >= 0) item.concChecks.splice(index, 1);
        const sources = checkSources.get(item.pid) ?? [];
        const owed = sources.findIndex((check) => check.dc === event.dc);
        const source = owed >= 0 ? sources.splice(owed, 1)[0].source : null;
        if (naturalOf(event.mode, event.dice) + event.mod < event.dc) endConcentration(item, source);
        break;
      }
      case 'deathsave': {
        const item = find(event.pid);
        if (item?.kind === 'pc') {
          item.pendingHp++;
          state.pcEffects.push({ seq: entry.seq, pid: item.pid, change: 'deathsave', die: event.die, born: entry.seq, rev: entry.seq });
        }
        break;
      }
      case 'attack':
        state.attacks.push({
          seq: entry.seq,
          pid: event.pid,
          target: event.target,
          name: event.name,
          natural: naturalOf(event.mode, event.dice),
          total: attackTotal(event),
          critical: isCritical(event),
          damage: damageTotal(event),
          outcome: 'pending',
          applied: 0,
          kind: 'attack',
          dice: event.dice,
          mode: event.mode,
          ...(event.level ? { level: event.level } : {}),
          ...(event.later ? { later: event.later } : {}),
          ...(event.ranged ? { ranged: true as const } : {}),
          ...(event.more ? { more: true as const } : {}),
        });
        if (event.conc) startConcentration(event.pid);
        break;
      case 'act': {
        const item = find(event.pid)!;
        state.acts.push({ seq: entry.seq, pid: event.pid, action: event.action, ...(event.target ? { target: event.target } : {}), cost: event.cost ?? (state.turn === event.pid ? 'action' : 'reaction') });
        if (event.action === 'dodge') item.dodging = true;
        break;
      }
      case 'roll':
        state.rolls.push(rollRecord(event, entry.seq, false, isDm));
        break;
      case 'dmg': {
        const record = recordOf(event.attack, event.target)!;
        record.damage = rolledTotal(event.damage);
        record.later = undefined;
        record.rolledLater = true;
        // Once the hit stands, the damage counts at once; a pending attack takes it when it is resolved
        if (record.outcome === 'hit' || record.outcome === 'half') settle(record, record.outcome, outcomeAmount(record.outcome, record.damage), entry.seq);
        break;
      }
      case 'reroll': {
        const record = recordOf(event.attack, event.target)!;
        if (record.kind === 'save') {
          const save = record.save!;
          const old = save.natural!;
          (record.rerolls ??= []).push({ pid: event.pid, old, die: event.die, keep: event.keep });
          if (event.keep === 'new') record.save = { ...save, natural: event.die, total: save.total! - old + event.die };
        } else {
          (record.rerolls ??= []).push({ pid: event.pid, old: record.natural, die: event.die, keep: event.keep });
          if (event.keep === 'new') {
            record.total += event.die - record.natural;
            record.natural = event.die;
            record.critical = event.die === 20;
          }
        }
        break;
      }
      case 'saveact':
        for (const target of event.targets) {
          if (!find(target)) continue;
          state.attacks.push({
            seq: entry.seq,
            pid: event.pid,
            target,
            name: event.name,
            natural: 0,
            total: 0,
            critical: false,
            damage: rolledTotal(event.damage),
            outcome: 'pending',
            applied: 0,
            kind: 'save',
            save: { ability: event.ability, dc: event.dc, half: event.half, total: null, natural: null },
            ...(event.condition ? { condition: event.condition } : {}),
            ...(event.level ? { level: event.level } : {}),
          });
        }
        if (event.conc) startConcentration(event.pid);
        break;
      case 'save': {
        const record = state.attacks.find((item) => item.seq === event.act && item.target === event.pid && item.kind === 'save')!;
        const natural = naturalOf(event.mode, event.dice);
        record.save = { ...record.save!, natural, total: natural + event.mod };
        break;
      }
      case 'effect': {
        const amount = rolledTotal(event.heal ?? event.damage);
        if (event.targets.length === 0) state.selfEffects.push({ seq: entry.seq, pid: event.pid, name: event.name });
        for (const target of event.targets) {
          if (!find(target)) continue;
          const record: AttackRecord = {
            seq: entry.seq,
            pid: event.pid,
            target,
            name: event.name,
            natural: 0,
            total: 0,
            critical: false,
            damage: amount,
            outcome: event.heal || event.damage ? 'pending' : 'hit',
            applied: 0,
            kind: 'effect',
            ...(event.heal ? { heals: true } : {}),
            ...(event.level ? { level: event.level } : {}),
          };
          state.attacks.push(record);
          // Healing and automatic damage take effect right away when a DM role
          // sent it, the author acts for the target, a player heals a player
          // character, or a player damages a monster or NPC (plan
          // 20261215_plan_encounter_gui.md, G3: DM roles undo or correct it).
          // Damage on other players' characters and healing of monsters and
          // NPCs wait for a DM role to resolve it (audit WP-05, F-A5-7)
          const character = find(target)?.characterId;
          const owned = !!character && acting.owners.get(character) === entry.authorId;
          const onCreature = !character && !!event.damage && !event.heal;
          if ((event.heal || event.damage) && (isDm || owned || (!!event.heal && !!character) || onCreature)) settle(record, 'hit', amount, entry.seq);
        }
        if (event.conc) startConcentration(event.pid);
        break;
      }
      case 'resolve': {
        const record = recordOf(event.attack, event.target)!;
        // A decided result that changes is a correction; the log shows both
        if (record.outcome !== 'pending' && !record.original && (record.outcome !== event.outcome || record.applied !== event.amount)) record.original = { outcome: record.outcome, applied: record.applied };
        settle(record, event.outcome, event.amount, entry.seq);
        break;
      }
      case 'pcstate': {
        const item = find(event.pid);
        if (item?.kind === 'pc') {
          // Reports from before the owner booked a DM role's set don't replace it (S4); older reports carry no `applied`
          const applied = event.applied ?? entry.seq;
          item.reported = Math.max(item.reported, event.applied ?? 0);
          if (item.setPending !== null && (event.applied === undefined || event.applied < item.setPending)) break;
          item.setPending = null;
          item.awaiting = false;
          item.pc = { hp: event.hp, hpMax: event.hpMax, temp: event.temp, dying: event.dying, dead: event.dead, conditions: event.conditions, deathSaves: event.deathSaves };
          item.pendingHp = state.pcEffects.filter((effect) => effect.pid === item.pid && effect.rev > applied).length;
          item.conditions = event.conditions;
          const change = state.pauses.at(-1)?.changes.find((entry) => entry.pid === item.pid);
          if (change && !change.after) change.after = item.pc;
          if (event.dying || event.dead) endConcentration(item, lastHit.get(item.pid) ?? null);
        }
        break;
      }
      case 'giveup': {
        const item = find(event.pid);
        if (item?.kind === 'pc') item.gaveUp = event.on;
        break;
      }
      case 'flee': {
        // Only a wish in the lobby: once the fight or a pursuit runs it no longer counts
        const item = find(event.pid);
        if (item?.kind === 'pc' && state.turn === null && !state.pursuit) item.flees = event.on;
        break;
      }
      case 'chase':
        state.pursuit = { quarry: event.quarry, lead: event.lead, strainFrom: event.strainFrom, round: 1, moves: [], last: [], obstacle: null, outcome: null, exhaustion: state.pursuit?.exhaustion ?? {}, history: [event.lead] };
        break;
      case 'move': {
        const pursuit = state.pursuit;
        const item = find(event.pid);
        if (!pursuit || pursuit.outcome || event.round !== pursuit.round || !item) break;
        const side = pursuitSide(state, item);
        if (!side || pursuit.moves.some((move) => move.pid === item.pid)) break;
        if (event.move !== 'run' && (side !== 'quarry' || (event.move === 'hide' && pursuit.lead < HIDE_FROM_LEAD))) break;
        const natural = naturalOf(event.mode, event.dice);
        const dc = strainDc(pursuit.round, pursuit.strainFrom);
        let strain: PursuitMoveRecord['strain'];
        if (dc !== null && event.con) {
          const total = event.con.dice[0] + event.con.mod;
          strain = { total, dc, failed: total < dc };
          if (strain.failed) {
            pursuit.exhaustion[item.pid] = (pursuit.exhaustion[item.pid] ?? 0) + 1;
            if (item.kind === 'pc') state.pcEffects.push({ seq: entry.seq, pid: item.pid, change: 'exhaustion', born: entry.seq, rev: entry.seq });
            if (item.kind === 'npc') state.npcEffects.push({ seq: entry.seq, pid: item.pid, change: 'exhaustion' });
          }
        }
        pursuit.moves.push({ seq: entry.seq, pid: item.pid, move: event.move, natural, total: natural + event.mod, ...(event.perception !== undefined ? { perception: event.perception } : {}), ...(event.speed !== undefined ? { speed: event.speed } : {}), ...(strain ? { strain } : {}) });
        break;
      }
      case 'chaseround': {
        const pursuit = state.pursuit;
        if (!pursuit || pursuit.outcome || event.round !== pursuit.round) break;
        const obstacles = pursuit.moves.filter((move) => move.move === 'obstacle').map((move) => move.total);
        pursuit.obstacle = obstacles.length > 0 ? Math.max(...obstacles) : null;
        pursuit.lead = event.lead;
        pursuit.history.push(event.lead);
        pursuit.last = pursuit.moves;
        pursuit.moves = [];
        if (event.hidden || event.lead >= LEAD_MAX) pursuit.outcome = 'escaped';
        else if (event.lead <= 0) pursuit.outcome = 'caught';
        else pursuit.round++;
        break;
      }
      case 'chaseoff':
        state.pursuit = null;
        break;
      case 'end':
        state.ended = true;
        state.result = event.result ?? null;
        state.xp = event.xp ?? null;
        break;
    }
  }
  while (!state.ended && passed < pauses.length && pauses[passed].resumedAt !== null) resume(pauses[passed]);
  return state;

  /** The fight goes on after a pause: characters wait for their owners' reports, today's roles count */
  function resume(pause: EncounterPause) {
    passed++;
    acting = pauses[passed] ?? authority;
    const characters = state.combatants.filter((item) => item.kind === 'pc' && item.characterId);
    for (const item of characters) item.awaiting = true;
    state.pauses.push({
      seq: pause.seq,
      pausedAt: pause.pausedAt,
      resumedAt: pause.resumedAt,
      changes: characters.map((item) => ({ pid: item.pid, before: item.pc, after: null })),
      concentrating: state.combatants.filter((item) => item.concentrating).map((item) => item.pid),
    });
  }

  function applyDm(event: DmEvent, seq: number) {
    if (event.t === 'notes') {
      state.notes = event.text;
      return;
    }
    if (event.t === 'reward') {
      const { t: _t, ...plan } = event;
      state.reward = plan;
      return;
    }
    if (event.t === 'use' || event.t === 'recharge') {
      const item = find(event.pid);
      const resource = item?.resources.find((candidate) => candidate.key === event.key);
      if (!item || !resource) return;
      const before = resource.spent;
      if (event.t === 'use') {
        resource.spent = Math.min(resource.max, Math.max(0, resource.spent + event.delta));
      } else if (resource.reset === 'recharge') {
        resource.due = false;
        if (event.die >= (resource.min ?? 6)) resource.spent = 0;
      }
      if (resource.spent !== before) spentChanged(item, resource, seq);
      return;
    }
    if (event.t === 'roll') {
      if (event.pid === undefined || find(event.pid)) state.rolls.push(rollRecord(event, seq, true, true));
      return;
    }
    if (event.t === 'hp') {
      const item = find(event.pid);
      if (item && item.kind !== 'pc') {
        item.hp = applyHpChange(item.hp, event.change, event.amount);
        // The maximum stays the NPC sheet's; only changes within it are booked
        if (item.kind === 'npc' && item.hp && event.change !== 'max') state.npcEffects.push({ seq, pid: item.pid, change: event.change, amount: event.amount, critical: false });
        if (event.change === 'damage') damaged(item, event.amount, seq);
      }
      return;
    }
    for (const entry of event.entries) {
      const item = find(entry.pid);
      if (!item) continue;
      item.stats = { ac: entry.ac, hpMax: entry.hpMax };
      if (entry.attacks) item.attacks = entry.attacks;
      if (entry.conSave !== undefined) item.conSave = entry.conSave;
      if (entry.saves) item.saves = entry.saves;
      if (entry.multi) item.multi = entry.multi;
      if (entry.npcId && item.kind === 'npc') item.npcId = entry.npcId;
      if (entry.source && item.kind === 'monster') item.source = entry.source;
      if (entry.chase) item.chase = entry.chase;
      // Only hidden opponents take name and picture from the DM-only stats
      if (item.hidden && entry.name) item.name = entry.name;
      if (item.hidden && entry.image) item.image = entry.image;
      if (entry.resources) item.resources = entry.resources.map((resource) => ({ ...resource, spent: resource.spent ?? 0, due: false }));
      if (!item.hp && entry.hpMax !== null && item.kind !== 'pc') item.hp = { hp: entry.hp ?? entry.hpMax, hpMax: entry.hpMax, temp: entry.temp ?? 0 };
      if (item.initiative === null) item.initMod = entry.initMod;
    }
  }

  /** Start of a combatant's turn: Legendary Action uses return, spent Recharge abilities ask for their d6 */
  function startTurn(pid: string, seq: number) {
    const item = find(pid);
    if (!item) return;
    state.turns.push({ seq, pid, round: state.round });
    item.spent = [];
    item.dodging = false;
    for (const resource of item.resources) {
      if (resource.reset === 'turn' && resource.spent > 0) {
        resource.spent = 0;
        spentChanged(item, resource, seq);
      }
      resource.due = resource.reset === 'recharge' && resource.spent > 0;
    }
  }

  /** An action without a cost is the action of the own turn, or a Reaction outside it */
  function spend(pid: string, cost: ExtraCost | undefined): ActionCost | null {
    const item = find(pid);
    if (!item) return null;
    const used: ActionCost = cost ?? (state.turn === pid ? 'action' : 'reaction');
    if (!item.spent.includes(used)) item.spent.push(used);
    return used;
  }

  function setCondition(item: Combatant, condition: ToggleCondition, on: boolean, seq: number) {
    item.conditions = on ? [...new Set([...item.conditions, condition])] : item.conditions.filter((entry) => entry !== condition);
    if (on && INCAPACITATING.has(condition)) endConcentration(item);
    state.conditionMarks.push({ seq, pid: item.pid, condition, on });
    if (item.kind === 'pc') {
      item.pendingHp++;
      state.pcEffects.push({ seq, pid: item.pid, change: 'condition', condition, on, born: seq, rev: seq });
    } else if (item.kind === 'npc') {
      state.npcEffects.push({ seq, pid: item.pid, change: 'condition', condition, on });
    }
  }

  /** The author's own last action, while the turn it was taken in runs and no DM role corrected it (S1) */
  function withdrawable(seq: number, authorId: string | null): boolean {
    if (authorId === null) return false;
    const ownedBy = (pid: string) => {
      const character = find(pid)?.characterId;
      return !!character && acting.owners.get(character) === authorId;
    };
    const mark = lastAction(state, (item) => ownedBy(item.pid));
    return !!mark && mark.seq === seq;
  }

  /**
   * Takes an action back (S1): its attacks and save parts count as never
   * dealt (hit points, death and concentration checks through `settle`), a
   * condition its failed save gave comes off, a standard action and the
   * concentration it started end, and the action economy it used is free
   * again. The owner's browser gives back what it paid (`paid`).
   */
  function withdraw(mark: ActionMark, seq: number) {
    mark.withdrawn = true;
    for (const record of state.attacks.filter((item) => mark.events.includes(item.seq))) {
      const gave = record.kind === 'save' && record.outcome === 'hit' ? record.condition : undefined;
      record.withdrawn = true;
      if (record.outcome !== 'void') settle(record, 'void', 0, seq);
      const target = gave ? find(record.target) : undefined;
      const given = !!gave && state.conditionMarks.some((entry) => entry.pid === record.target && entry.condition === gave && entry.on && entry.seq > mark.seq);
      if (target && gave && given && target.conditions.includes(gave)) setCondition(target, gave, false, seq);
    }
    state.acts = state.acts.filter((record) => !mark.events.includes(record.seq));
    state.selfEffects = state.selfEffects.filter((record) => !mark.events.includes(record.seq));
    const item = find(mark.pid);
    if (!item) return;
    const since = state.turns.findLast((turn) => turn.pid === item.pid)?.seq ?? 0;
    if (!state.acts.some((record) => record.pid === item.pid && record.action === 'dodge' && record.seq > since)) item.dodging = false;
    if (concStart.get(item.pid) === mark.seq && item.concentrating) {
      item.concentrating = false;
      item.concChecks = [];
      checkSources.delete(item.pid);
      concStart.delete(item.pid);
    }
    if (!state.actionMarks.some((other) => !other.withdrawn && other.pid === item.pid && other.cost === mark.cost && other.seq > since)) item.spent = item.spent.filter((cost) => cost !== mark.cost);
  }

  function spentChanged(item: Combatant, resource: TrackedResource, seq: number) {
    if (item.kind === 'npc') state.npcEffects.push({ seq, pid: item.pid, change: 'spent', key: resource.key, spent: resource.spent });
  }

  /** Damage to a concentrating combatant asks for a Constitution save; 0 hit points end concentration */
  /** Sets an outcome and applies the change in hit points against what was applied before */
  function settle(record: AttackRecord, outcome: AttackOutcome, amount: number, seq: number) {
    const first = record.outcome === 'pending';
    const before = record.applied;
    // Healing counts the other way round
    const delta = (amount - record.applied) * (record.heals ? -1 : 1);
    record.outcome = outcome;
    record.applied = amount;
    const target = find(record.target);
    if (!target || delta === 0) return;
    const critical = delta > 0 && (first || before === 0) && record.critical;
    if (target.kind === 'pc') {
      // One effect per attack and target at the attack's place, whose amount follows every correction (S4)
      target.pendingHp++;
      const key = `${record.seq}:${target.pid}`;
      const effect = attackEffects.get(key);
      if (effect && (effect.change === 'damage' || effect.change === 'heal')) {
        effect.amount = amount;
        effect.critical = !record.heals && record.critical;
        effect.rev = seq;
      } else {
        const created: PcEffect = { seq: record.seq, pid: target.pid, change: record.heals ? 'heal' : 'damage', amount, critical: !record.heals && record.critical, born: seq, rev: seq, attack: true };
        attackEffects.set(key, created);
        state.pcEffects.push(created);
      }
    } else if (target.hp) {
      target.hp = applyHpChange(target.hp, delta > 0 ? 'damage' : 'heal', Math.abs(delta));
      if (target.kind === 'npc') state.npcEffects.push({ seq, pid: target.pid, change: delta > 0 ? 'damage' : 'heal', amount: Math.abs(delta), critical });
    }
    if (delta > 0) damaged(target, delta, record.seq);
    // Damage taken back in full no longer counts for concentration (S4)
    else if (!record.heals && amount === 0) retract(target, record.seq);
  }

  function recordOf(seq: number, target: string | undefined): AttackRecord | undefined {
    return state.attacks.find((item) => item.seq === seq && (target === undefined || item.target === target));
  }

  /** An attack whose damage is still to roll, with dice that fit its formula and a Critical Hit */
  function damageOwed(seq: number, target: string, damage: RolledDice): boolean {
    const record = state.attacks.find((item) => item.seq === seq && item.target === target && item.kind === 'attack');
    if (!record?.later || record.outcome === 'miss' || record.outcome === 'none' || record.outcome === 'void' || damage.formula !== record.later) return false;
    const parsed = parseDamage(record.later);
    const count = parsed ? parsed.terms.reduce((sum, term) => sum + term.count, 0) * (record.critical ? 2 : 1) : -1;
    return damage.dice.length === count;
  }

  /**
   * A re-roll may change a d20 that waits for its outcome: the attacker's or
   * the target's on an attack, the saver's on a rolled save; once per
   * combatant and roll (M9)
   */
  function rerollOpen(seq: number, target: string, pid: string): boolean {
    const record = state.attacks.find((item) => item.seq === seq && item.target === target && item.kind !== 'effect');
    if (!record || record.outcome !== 'pending' || record.rerolls?.some((entry) => entry.pid === pid)) return false;
    if (record.kind === 'save') return pid === record.target && record.save?.natural !== null && record.save?.natural !== undefined;
    return pid === record.pid || pid === record.target;
  }

  /** A save the target still owes */
  function owedSave(seq: number, target: string): boolean {
    const record = state.attacks.find((item) => item.seq === seq && item.target === target && item.kind === 'save');
    return !!record && record.outcome === 'pending' && record.save?.total === null;
  }

  /** A new concentration spell replaces the one before */
  function startConcentration(pid: string) {
    const item = find(pid);
    if (!item) return;
    concStart.set(pid, current);
    item.concentrating = true;
    item.concChecks = [];
    item.concBack = null;
    lost.delete(pid);
    checkSources.delete(pid);
  }

  /** `source`: the attack or DM change that dealt the damage */
  function damaged(item: Combatant, amount: number, source: number) {
    lastHit.set(item.pid, source);
    if (!item.concentrating) return;
    if (item.hp && item.hp.hp === 0) {
      endConcentration(item, source);
      return;
    }
    const dc = concentrationDc(amount);
    item.concChecks.push(dc);
    checkSources.set(item.pid, [...(checkSources.get(item.pid) ?? []), { dc, source }]);
  }

  /** `source`: the damage that ended it, so taking that damage back brings concentration back */
  function endConcentration(item: Combatant, source: number | null = null) {
    if (item.concentrating) lost.set(item.pid, { seq: current, source });
    item.concentrating = false;
    item.concChecks = [];
    item.concBack = null;
    checkSources.delete(item.pid);
  }

  /**
   * Damage taken back (S4): the concentration check it asked for is no
   * longer owed, and concentration it ended comes back; DM roles then check
   * the spell's effects (`concBack`)
   */
  function retract(item: Combatant, source: number) {
    const sources = checkSources.get(item.pid) ?? [];
    for (const check of sources.filter((entry) => entry.source === source)) {
      const index = item.concChecks.indexOf(check.dc);
      if (index >= 0) item.concChecks.splice(index, 1);
    }
    checkSources.set(item.pid, sources.filter((entry) => entry.source !== source));
    const ended = lost.get(item.pid);
    if (item.concentrating || !ended || ended.source !== source) return;
    lost.delete(item.pid);
    item.concentrating = true;
    item.concBack = { at: current, since: ended.seq };
  }

  /** An attack resolves once; later outcomes must say they replace it */
  function resolvable(seq: number, target: string | undefined, override: boolean): boolean {
    const record = recordOf(seq, target);
    if (!record) return false;
    // What a player character took before a pause is final (phase 4, 4.3)
    if (override && attackEffects.has(`${record.seq}:${record.target}`) && attackEffects.get(`${record.seq}:${record.target}`)!.born <= lastPause(state)) return false;
    // A save action's part waits for the save, unless DM roles settle it by hand
    return (record.outcome === 'pending') !== override;
  }

  function playerMayApply(event: PublicEvent, authorId: string | null): boolean {
    if (authorId === null) return false;
    // Checked for every author by `withdrawable`
    if (event.t === 'withdraw') return true;
    if (event.t === 'attack' || event.t === 'saveact' || event.t === 'effect' || event.t === 'save' || event.t === 'act') {
      const item = find(event.pid);
      return !!item?.characterId && acting.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'dmg') {
      const record = recordOf(event.attack, event.target);
      const item = record ? find(record.pid) : undefined;
      return !!item?.characterId && acting.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'reroll') {
      const item = find(event.pid);
      return !!item?.characterId && acting.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'roll') {
      // A player rolls as nobody or as an own character
      if (event.pid === undefined) return true;
      const item = find(event.pid);
      return !!item?.characterId && acting.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'init') {
      const item = find(event.pid);
      return !!item?.characterId && acting.owners.get(item.characterId) === authorId && item.initiative === null;
    }
    if (event.t === 'cond' || event.t === 'conc' || event.t === 'concsave' || event.t === 'deathsave') {
      const item = find(event.pid);
      return !!item?.characterId && acting.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'flee') {
      const item = find(event.pid);
      return !!item?.characterId && acting.owners.get(item.characterId) === authorId && state.turn === null;
    }
    if (event.t === 'giveup' || event.t === 'move') {
      const item = find(event.pid);
      return !!item?.characterId && acting.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'pcstate') {
      const item = find(event.pid);
      return !!item?.characterId && acting.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'turn') {
      const current = state.turn ? find(state.turn) : undefined;
      const next = nextTurn(state);
      return !!current?.characterId && acting.owners.get(current.characterId) === authorId && !!next && next.pid === event.pid && next.round === event.round;
    }
    return false;
  }
}

/**
 * Whether the fight looks decided (phase E4), for the DM's end prompt:
 * victory when every opponent is defeated; defeat when more than half of the
 * player characters gave up, or when every player character is dying or dead
 * and every ally is defeated.
 */
export function decidedResult(state: EncounterState): EncounterResult | null {
  if (state.ended || state.turn === null) return null;
  const foes = state.combatants.filter((item) => item.side === 'enemies');
  const players = state.combatants.filter((item) => item.kind === 'pc' && item.side === 'players');
  const allies = state.combatants.filter((item) => item.side === 'allies');
  if (players.length > 0 && players.filter((item) => item.gaveUp).length * 2 > players.length) return 'defeat';
  const down = (item: Combatant) => (item.kind === 'pc' ? !!item.pc && (item.pc.dying || item.pc.dead) : item.health === 'defeated');
  if (players.length > 0 && players.every(down) && allies.every(down)) return 'defeat';
  if (foes.length > 0 && foes.every((item) => item.health === 'defeated')) return 'victory';
  return null;
}

/** Whether a combatant can still move (pursuits): not defeated, dying or dead */
const canMove = (item: Combatant) => (item.kind === 'pc' ? !(item.pc && (item.pc.dying || item.pc.dead)) : item.health !== 'defeated');

/** A combatant's part in the pursuit: fleeing, pursuing or none (neutral, down, no pursuit) */
export function pursuitSide(state: EncounterState, item: Combatant): 'quarry' | 'pursuer' | null {
  if (!state.pursuit || !canMove(item)) return null;
  const camp = campOf(item.side);
  if (camp === 'neutral') return null;
  const quarryCamp = state.pursuit.quarry === 'players' ? 'friend' : 'foe';
  return camp === quarryCamp ? 'quarry' : 'pursuer';
}

/** Exhaustion of a monster or NPC in the pursuit: its level before plus what the pursuit added (DM roles) */
export const pursuitExhaustion = (state: EncounterState, item: Combatant): number => (item.chase?.exhaustion ?? 0) + (state.pursuit?.exhaustion[item.pid] ?? 0);

/**
 * Speed bonus of a run (phase E6): 1 per 10 feet above the slowest mover of
 * the other side, after Exhaustion. Monsters and NPCs take their Speed from
 * the DM-only stats, player characters from their move; movers whose Speed
 * is unknown don't count.
 */
export function pursuitSpeedBonus(state: EncounterState, pid: string): number {
  const pursuit = state.pursuit;
  const item = state.combatants.find((other) => other.pid === pid);
  if (!pursuit || !item) return 0;
  const speedOf = (other: Combatant): number | null => {
    if (other.kind === 'pc') return pursuit.moves.find((move) => move.pid === other.pid)?.speed ?? null;
    return other.chase ? exhaustedSpeed(other.chase.speed, pursuitExhaustion(state, other)) : null;
  };
  const own = speedOf(item);
  const side = pursuitSide(state, item);
  if (own === null || !side) return 0;
  const others = state.combatants.filter((other) => { const otherSide = pursuitSide(state, other); return otherSide !== null && otherSide !== side; }).flatMap((other) => speedOf(other) ?? []);
  return speedBonus(own, others.length > 0 ? Math.min(...others) : null);
}

/**
 * DM roles close a pursuit round (phase E6): the best runs of both sides
 * (with the speed bonus) move the lead (an obstacle of the round before blocks pursuers below its
 * DC); a quarry that hides at or above the best passive Perception of the
 * pursuers escapes. Pursuer values come from the DM-only stats or, for
 * player characters, from their moves.
 */
export function closePursuitRound(state: EncounterState): { lead: number; hidden: boolean } | null {
  const pursuit = state.pursuit;
  if (!pursuit || pursuit.outcome) return null;
  const byPid = new Map(state.combatants.map((item) => [item.pid, item]));
  const sideOf = (pid: string) => {
    const item = byPid.get(pid);
    return item ? pursuitSide(state, item) : null;
  };
  const best = (values: number[]) => (values.length > 0 ? Math.max(...values) : 0);
  // The speed bonus counts for the lead; an obstacle is met by the roll alone
  const run = (move: PursuitMoveRecord) => move.total + pursuitSpeedBonus(state, move.pid);
  const quarryRun = best(pursuit.moves.filter((move) => move.move === 'run' && sideOf(move.pid) === 'quarry').map(run));
  const pursuerRun = best(
    pursuit.moves.filter((move) => move.move === 'run' && sideOf(move.pid) === 'pursuer' && (pursuit.obstacle === null || move.total >= pursuit.obstacle)).map(run),
  );
  const pursuers = state.combatants.filter((item) => pursuitSide(state, item) === 'pursuer');
  const perception = best(pursuers.map((item) => item.chase?.perception ?? pursuit.moves.find((move) => move.pid === item.pid)?.perception ?? 10));
  const hidden = pursuit.lead >= HIDE_FROM_LEAD && pursuit.moves.some((move) => move.move === 'hide' && sideOf(move.pid) === 'quarry' && move.total >= perception);
  const lead = Math.max(0, Math.min(LEAD_MAX, pursuit.lead + leadChange(quarryRun - pursuerRun)));
  return { lead, hidden };
}

function rollRecord(event: { label: string; roll: RolledDice; pid?: string }, seq: number, hidden: boolean, byDm: boolean): RollRecord {
  return { seq, ...(event.pid !== undefined ? { pid: event.pid } : {}), label: event.label, roll: event.roll, total: rolledTotal(event.roll), hidden, byDm };
}
