/**
 * What the events of a running encounter look like (phase P5d; split from
 * events.ts, fix plan documentation/20261223_audit_2a_fixplan.md, S9): the
 * event types with their limits and lists of values. Rules numbers stand in
 * eventRules.ts, the parsers in eventParts.ts and eventParse.ts.
 */
import type { ChaseValues, PursuitMove, PursuitQuarry } from './pursuit';
import type { RoundRules } from './pursuitRules';
import type { EncounterSide, LootLine, LootMode, Slide } from './prepared';
import type { Faction, FactionRelation, RelationEntry } from './factions';
import type { Difficulty } from './difficulty';
import type { ToggleCondition } from '../play/conditions';
import type { Ability, CreatureType, WeaponMastery } from '../srd/schema';
import type { ImageCrop } from '../images/crop';
import type { PortraitRef } from '../rules/srd521/parse';
import type { ActAction } from '../play/standardActions';
import type { ActionPaid } from '../play/paid';

export const EVENT_VERSION = 1;
export const COMBATANT_NAME_MAX = 80;
export const COMBATANTS_MAX = 120;
export const TITLE_MAX = 120;
export const PLACE_MAX = 200;

export const ENCOUNTER_RESULTS = ['victory', 'defeat'] as const;
export type EncounterResult = (typeof ENCOUNTER_RESULTS)[number];

export const COMBATANT_KINDS = ['pc', 'npc', 'monster'] as const;
export type CombatantKind = (typeof COMBATANT_KINDS)[number];

/** What players see of a monster's health (plan section 6: a description, not hit points) */
export const HEALTH_STATES = ['unhurt', 'scratched', 'bloodied', 'nearly', 'defeated'] as const;
export type HealthState = (typeof HEALTH_STATES)[number];

export interface JoinedCombatant {
  /** Id within the encounter */
  pid: string;
  name: string;
  side: EncounterSide;
  kind: CombatantKind;
  /** Player characters: the character, whose owner rolls its initiative */
  characterId?: string;
  /** Surprised: initiative is rolled with disadvantage (SRD 5.2.1) */
  surprised?: boolean;
  /** The picture every member sees (plan 20261215_plan_encounter_gui.md, G1); player characters use their card instead */
  image?: CombatantImage;
  /**
   * Hidden from players (G7, a switch of the prepared encounter): joins
   * without name and picture, which travel in its DM-only stats entry until
   * a DM role sends `unveil`; players see it as unknown
   */
  hidden?: true;
  /**
   * Hidden opponents whose kind players may know (plan 20261220 phase 8):
   * the creature type, shown as "Unknown undead" with its fog picture as
   * `image` (`monster-<type>`, the only picture a hidden combatant carries)
   */
  creatureType?: CreatureType;
}

/**
 * A combatant's picture: an SRD image (path in the `srd-images` bucket with
 * the avatar crop), an encrypted portrait (NPCs), whose key travels inside
 * the campaign-encrypted event, or the painted fog picture of its creature
 * type (`monster-<type>`, plan 20261220 phase 8) for creatures without one
 */
export type CombatantImage = { srd: string; crop?: ImageCrop } | { portrait: PortraitRef } | { art: string };

export interface Revealed {
  ac: number;
  hp: number;
  hpMax: number;
}

/**
 * Factions of the fight (plan 20261221/05, phase 1), from DM roles: for
 * everyone, or in `gm` scope while a faction is hidden. Older pages leave
 * them out and go by the sides.
 */
export type FactionEvent =
  /** Factions that join the fight; public ones after the first were hidden until now */
  | { t: 'factions'; factions: Faction[]; relations?: RelationEntry[] }
  /** Combatants of a faction, with its side from now on */
  | { t: 'belong'; faction: string; pids: string[] }
  /** Two factions stand differently to each other from now on */
  | { t: 'relate'; a: string; b: string; relation: FactionRelation };

/** Events everyone reads */
export type PublicEvent =
  | { t: 'start'; title: string }
  /** What the players read in the lobby (phase E3): the description and where it happens */
  /** `difficulty`: the band the starting DM's browser computed (G7 lobby header) */
  | { t: 'brief'; description?: string; place?: string; difficulty?: Difficulty }
  /** The presentation the players page through in the lobby (phase E3) */
  | { t: 'story'; slides: Slide[] }
  | { t: 'join'; combatants: JoinedCombatant[] }
  | { t: 'leave'; pid: string }
  /** DM roles set or hide a combatant's picture (G1); null hides it */
  | { t: 'look'; pid: string; image: CombatantImage | null }
  /** `dice`: the d20s rolled (two with advantage or disadvantage); `value` = kept die + `mod` */
  | { t: 'init'; pid: string; value: number; dice: number[]; mod: number }
  /** Several initiatives at once (DM roles: monsters at the start, "roll the missing") */
  | { t: 'inits'; rolls: InitEntry[] }
  | { t: 'order'; pids: string[] }
  | { t: 'turn'; pid: string; round: number }
  | { t: 'health'; pid: string; state: HealthState }
  | ({ t: 'reveal'; pid: string } & Revealed)
  | { t: 'hide'; pid: string }
  /** DM roles show a hidden opponent with its name and picture (G7) */
  | { t: 'unveil'; pid: string; name: string; image?: CombatantImage }
  /** DM roles change a player character's hit points; the owner's browser books it into the sheet (phase P6b) */
  | { t: 'pchp'; pid: string; change: PcHpChange; amount: number; critical?: true; lower?: true }
  /**
   * DM roles set a player character's hit points (S4): absolute values that
   * win over what the owner's browser reported before booking them; `lower`
   * lowers Exhaustion 6 to 5
   */
  | PcSetEvent
  /** DM roles take back a change of theirs (`pchp`, `pcset`) or a death save roll (S4): the track is derived as if it never happened */
  | { t: 'pcundo'; event: number }
  /**
   * A player takes back the own character's last action (S1) while its turn
   * runs: `event` is the action's first event; its effects count as if it
   * never happened
   */
  | { t: 'withdraw'; event: number }
  /**
   * The owner's browser reports the character's hit points after a change;
   * `applied`: the last encounter event booked into them (S4, absent in older reports)
   */
  | ({ t: 'pcstate'; pid: string; applied?: number } & PcHitPoints)
  /** An attack roll with its damage roll (phase P6c); DM roles resolve it against the target's AC */
  | AttackEvent
  /** A save action (phase E5): damage rolled once, every target saves */
  | SaveActionEvent
  /** A target's saving throw against a save action */
  | { t: 'save'; act: number; pid: string; mode: AttackMode; dice: number[]; mod: number }
  /** An action without a roll against its targets (phase E5): healing, automatic damage, a spell that only starts concentration */
  | EffectEvent
  /**
   * DM roles: outcome and damage of an attack, a target's part of a save
   * action or an effect (`target`); `override` replaces an earlier outcome
   */
  | { t: 'resolve'; attack: number; target?: string; outcome: AttackOutcome; amount: number; override?: true }
  /** The damage of an attack rolled after its hit (G4); dice doubled on a Critical Hit */
  | { t: 'dmg'; attack: number; target: string; damage: RolledDice }
  /**
   * A homebrew re-roll (plan 20261215_plan_homebrew_mechanics_and_reserve.md,
   * M9): `pid` uses its trait on the attack's d20 (its own attack, or an
   * attack against it) or on its own save (`target` is the saver); `die` is
   * the new d20, `keep` the one that counts by the trait's rule
   */
  | RerollEvent
  /** A condition on or off (phase P6d); for player characters it is booked into the sheet */
  | { t: 'cond'; pid: string; condition: ToggleCondition; on: boolean }
  /** Concentration starts or ends */
  | { t: 'conc'; pid: string; on: boolean }
  /** Constitution save to keep concentration after damage; below the DC it ends */
  | { t: 'concsave'; pid: string; dc: number; mode: AttackMode; dice: number[]; mod: number }
  /** A death save of a player character at 0 hit points; booked into the sheet */
  | { t: 'deathsave'; pid: string; die: number }
  /** A player character gives up the fight, or rejoins it (phase E4) */
  | { t: 'giveup'; pid: string; on: boolean }
  /** The wish of a player's character in the lobby (plan 20261221/05, phase 3): `on` to flee, off to fight; the DM roles decide */
  | { t: 'flee'; pid: string; on: boolean }
  | LobbyModeEvent
  /** A standard action other than Attack and Magic (S2); Dodge lasts until the actor's next turn */
  | ActEvent
  /** A free roll from the dice tray in the fight (S3); in `gm` scope a DM role's hidden roll */
  | RollEvent
  /** DM roles start a pursuit (phase E6, house rule): who flees, the lead and the first strain round */
  | { t: 'chase'; quarry: PursuitQuarry; lead: number; strainFrom: number }
  /** A combatant's move in a pursuit round, with the strain save when it is due */
  | MoveEvent
  /** DM roles close a pursuit round with the new lead; `hidden`: the quarry hid */
  | { t: 'chaseround'; round: number; lead: number; hidden?: true }
  /** DM roles leave the pursuit: back to the fight */
  | { t: 'chaseoff' }
  | PursuitEvent
  | RunEvent
  | FactionEvent
  /** `result`: how the fight ended, when the DM chose it (phase E4) */
  /** `xp`: Experience Points of the defeated opponents, computed by the ending DM's browser for the end screen (plan G7) */
  | { t: 'end'; result?: EncounterResult; xp?: number };

export const REROLL_KEEPS_IN_EVENTS = ['new', 'old'] as const;
export interface RerollEvent {
  t: 'reroll';
  attack: number;
  target: string;
  pid: string;
  die: number;
  keep: (typeof REROLL_KEEPS_IN_EVENTS)[number];
}

/** A free roll from the dice tray (S3): what was rolled, by whom if a combatant rolled it */
export interface RollEvent {
  t: 'roll';
  label: string;
  roll: RolledDice;
  pid?: string;
}

/** Longest label of a free roll */
export const ROLL_LABEL_MAX = 80;

export interface ActEvent {
  t: 'act';
  pid: string;
  action: ActAction;
  /** Help: the creature helped */
  target?: string;
  /** Taken as a Bonus Action (Cunning Action, Nimble Escape) */
  cost?: 'bonus';
  /** What the owner's play state spent on it (a trait that gives Dash as a Bonus Action a few times) */
  paid?: ActionPaid;
}

export interface MoveEvent {
  t: 'move';
  pid: string;
  round: number;
  move: PursuitMove;
  mode: AttackMode;
  dice: number[];
  mod: number;
  /** Player characters among the pursuers: their passive Perception against hiding */
  perception?: number;
  /** Player characters: their Speed after Exhaustion, for the speed bonus */
  speed?: number;
  /** The Constitution save against strain */
  con?: { dice: number[]; mod: number };
}

/** What DM roles choose in the lobby before the first turn: everyone then rolls initiative; `open` takes the choice back */
export const LOBBY_MODES = ['open', 'fight', 'pursuit'] as const;
export interface LobbyModeEvent {
  t: 'lobbymode';
  mode: (typeof LOBBY_MODES)[number];
}

/** Where a pursuit runs: every kind of place has its table of complications (plan 20261221/05, section 5) */
export const SURROUNDINGS = ['town', 'forest', 'road', 'desert', 'snow', 'mountains', 'swamp', 'caves', 'coast'] as const;
export type Surroundings = (typeof SURROUNDINGS)[number];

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

export const ROLL_MODES = ['normal', 'advantage', 'disadvantage'] as const;
export type AttackMode = (typeof ROLL_MODES)[number];
export const ATTACK_NAME_MAX = 80;

/**
 * What an action uses of the turn (G5, SRD 5.2.1 "Actions", "Bonus Actions",
 * "Reactions"). Events carry only the two that differ from the default: an
 * action on the own turn, a reaction outside it.
 */
export const ACTION_COSTS = ['action', 'bonus', 'reaction'] as const;
export type ActionCost = (typeof ACTION_COSTS)[number];
export type ExtraCost = Exclude<ActionCost, 'action'>;

export interface AttackEvent {
  t: 'attack';
  /** Attacker */
  pid: string;
  target: string;
  name: string;
  mode: AttackMode;
  /** One d20, two with advantage or disadvantage */
  dice: number[];
  mod: number;
  /** Damage roll; dice doubled on a natural 20 */
  damage: RolledDice | null;
  /**
   * Damage rolled as its own step once the attack hit (G4, player
   * characters): the formula, with `damage` null; a `dmg` event follows
   */
  later?: string;
  /** A spell: the slot level it was cast with */
  level?: number;
  /** The action starts concentration */
  conc?: true;
  /** A Bonus Action or a Reaction (G5) */
  cost?: ExtraCost;
  /** What the owner's play state spent on it, given back when the action is taken back (S1) */
  paid?: ActionPaid;
  /** A ranged attack (S3: the log's symbol) */
  ranged?: true;
  /** One more target of the attack event before it: the log shows both as one action (S3) */
  more?: true;
}

/** A rolled formula: its dice in order and the modifier */
export interface RolledDice {
  formula: string;
  dice: number[];
  mod: number;
}

export interface SaveActionEvent {
  t: 'saveact';
  pid: string;
  targets: string[];
  name: string;
  ability: Ability;
  dc: number;
  /** Half damage on a success */
  half: boolean;
  damage: RolledDice | null;
  /** Condition on a failed save */
  condition?: ToggleCondition;
  level?: number;
  conc?: true;
  cost?: ExtraCost;
  paid?: ActionPaid;
}

export interface EffectEvent {
  t: 'effect';
  pid: string;
  targets: string[];
  name: string;
  heal?: RolledDice;
  damage?: RolledDice;
  level?: number;
  conc?: true;
  cost?: ExtraCost;
  paid?: ActionPaid;
}

export const ACTION_TARGETS_MAX = 20;

/**
 * 'hit': full effect (a failed save); 'half': resistance or a saved effect;
 * 'none': the DM rules it has no effect, or a save succeeded; 'void': taken
 * back by DM roles (phase E5)
 */
export const ATTACK_OUTCOMES = ['hit', 'miss', 'half', 'none', 'void'] as const;
export type AttackOutcome = (typeof ATTACK_OUTCOMES)[number];

/** An attack option of a combatant (sheet weapons, stat block actions, entered by hand) */
export interface AttackOption {
  name: string;
  /** Attack bonus; save and effect actions roll none */
  toHit: number;
  /** Damage formula (`1d8+3`), null when the attack deals none */
  damage: string | null;
  /** Save actions (phase E5): the targets save instead of an attack roll */
  save?: { ability: Ability; dc: number; half: boolean };
  /** Condition on a failed save */
  condition?: ToggleCondition;
  /** Effect actions: no roll against the targets (healing, automatic damage, buffs) */
  effect?: true;
  /** Healing formula of an effect action */
  heal?: string;
  /** The action starts concentration */
  concentration?: true;
  /** A ranged attack (G4; only the symbol of the action card) */
  ranged?: true;
  /** A Bonus Action or a Reaction instead of an action (G5) */
  cost?: ExtraCost;
  /** Weapon attacks of characters who may use the weapon's mastery (G4; a hint, nothing is applied) */
  mastery?: WeaponMastery;
}

export const ATTACK_OPTIONS_MAX = 16;
export const MULTIATTACK_MAX = 6;

/** 'revive' corrects a death that should not have happened: `amount` hit points, `lower` lowers Exhaustion 6 to 5 (S0, B1) */
export const PC_HP_CHANGES = ['damage', 'heal', 'temp', 'revive'] as const;
export type PcHpChange = (typeof PC_HP_CHANGES)[number];

export interface PcSetEvent {
  t: 'pcset';
  pid: string;
  hp: number;
  temp?: number;
  deathSaves?: { successes: number; failures: number };
  lower?: true;
}

/** Hit points of a player character as its sheet has them */
export interface PcHitPoints {
  hp: number;
  hpMax: number;
  temp: number;
  /** At 0 hit points and not stable */
  dying: boolean;
  dead: boolean;
  /** Conditions set on the sheet (phase P6d) */
  conditions: ToggleCondition[];
  deathSaves: { successes: number; failures: number };
}

/** Events only DM roles read */
export interface StatsEntry {
  pid: string;
  ac: number | null;
  hpMax: number | null;
  initMod: number;
  /** Attacks from the stat block (phase P6c); absent when none */
  attacks?: AttackOption[];
  /** Constitution save bonus from the stat block (phase P6d) */
  conSave?: number;
  /** Save bonuses of all abilities (phase E5) */
  saves?: Partial<Record<Ability, number>>;
  /** Multiattack: the attack names it makes, in order (phase E5) */
  multi?: string[];
  /** Current hit points when below the maximum (NPCs enter wounded) */
  hp?: number;
  /** Temporary hit points at the start */
  temp?: number;
  /** NPCs: the NPC behind the combatant (kept from players, unlike `characterId`) */
  npcId?: string;
  /** Limited abilities of the stat block: legendary actions and resistances, Recharge, X/Day */
  resources?: ResourceEntry[];
  /** Monsters: the stat block behind the combatant (`srd:<slug>` or `creature:<id>`), for loot and XP (phase L4) */
  source?: string;
  /** What the combatant brings to a pursuit (phase E6) */
  chase?: ChaseValues;
  /** Hidden opponents (G7): the name and picture players get with `unveil` */
  name?: string;
  image?: CombatantImage;
}

/** Legendary Actions and Legendary Resistance; other keys name a limited stat block entry */
export const LEGENDARY_ACTIONS = 'legendary-actions';
export const LEGENDARY_RESISTANCE = 'legendary-resistance';
export const RESOURCE_RESETS = ['turn', 'recharge', 'day'] as const;
/** When spent uses return: at the start of the creature's turn, on a d6 roll at its start, or not in this fight */
export type ResourceReset = (typeof RESOURCE_RESETS)[number];
export const RESOURCES_MAX = 16;

/** A limited ability of a stat block, as DM roles track it in an encounter */
export interface ResourceEntry {
  key: string;
  /** Entry name as printed (absent for the legendary counters, which the UI names) */
  name?: string;
  max: number;
  reset: ResourceReset;
  /** Recharge: the lowest d6 result that regains it */
  min?: number;
  /** Uses spent when the encounter starts (NPCs bring them from their play state) */
  spent?: number;
}

export interface InitEntry {
  pid: string;
  value: number;
  dice: number[];
  mod: number;
}

/** Loot and XP of one opponent group, by its combatants */
export interface RewardGroup {
  pids: string[];
  /** Loot each of them carries; absent: the gear of the stat block */
  loot?: LootLine[];
  /** XP of each of them, instead of the stat block's */
  xp?: number;
}

export interface RewardPlan {
  mode: LootMode;
  groups: RewardGroup[];
  /** Loot beside what the opponents carry */
  items?: LootLine[];
  coins?: Record<string, number>;
  /** XP of the whole encounter */
  xp?: number;
}

export const REWARD_GROUPS_MAX = 30;
export const REWARD_LINES_MAX = 20;

/** Hit point changes DM roles make to monsters and NPCs (phase P6a) */
export const HP_CHANGES = ['damage', 'heal', 'temp', 'max'] as const;
export type HpChange = (typeof HP_CHANGES)[number];
export const HP_MAX = 10_000;

export type DmEvent =
  | { t: 'stats'; entries: StatsEntry[] }
  | { t: 'notes'; text: string }
  /** Planned loot and XP of the encounter (phase E2), read when it ends */
  | ({ t: 'reward' } & RewardPlan)
  /** 'temp' sets temporary hit points (they don't stack), 'max' sets the maximum (NPCs without values) */
  | { t: 'hp'; pid: string; change: HpChange; amount: number }
  /** A use of a limited ability spent (+1) or given back (-1) */
  | { t: 'use'; pid: string; key: string; delta: 1 | -1 }
  /** The d6 for a Recharge ability at the start of the creature's turn */
  | { t: 'recharge'; pid: string; key: string; die: number }
  /** A hidden roll from the dice tray (S3) */
  | RollEvent
  /** Hidden factions, their members and relations */
  | FactionEvent;

/** Hit points DM roles track for a monster or NPC */
export interface HitPoints {
  hp: number;
  hpMax: number;
  temp: number;
}

export type EventScope = 'all' | 'gm';

/** A decrypted event with what the server says about it */
export interface EncounterEvent {
  seq: number;
  authorId: string | null;
  scope: EventScope;
  createdAt: string;
  event: PublicEvent | DmEvent;
}
