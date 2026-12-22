/**
 * Events of a running encounter (phase P5d). Each event is one encrypted
 * row of campaign_encounter_events; the state is derived from the list in
 * the browser (state.ts). Scope 'all' events are read by every member,
 * scope 'gm' events (exact monster values, notes) by DM roles only.
 */
import { isChase, isLead, isStrainFrom, type ChaseValues, LEAD_MAX, PURSUIT_MOVES, PURSUIT_QUARRIES, type PursuitMove, type PursuitQuarry } from './pursuit';
import { ENCOUNTER_DESCRIPTION_MAX, ENCOUNTER_SIDES, LOOT_MODES, parseCoins, parseLootLines, parseSlides, XP_MAX, type EncounterSide, type LootLine, type LootMode, type Slide } from './prepared';
import { parseDice, type DiceFormula } from '../play/dice';
import { TOGGLE_CONDITIONS, type ToggleCondition } from '../play/conditions';
import { ABILITIES, CREATURE_TYPES, WEAPON_MASTERIES, type Ability, type CreatureType, type WeaponMastery } from '../srd/schema';
import { isObject } from '../validate';
import { parseImageCrop, type ImageCrop } from '../images/crop';
import { isSrdImagePath } from '../srd/overrides';
import { parsePortraitRef, type PortraitRef } from '../rules/srd521/parse';
import { DIFFICULTIES, type Difficulty } from './difficulty';
import { ACT_TARGETED, isActAction, type ActAction } from '../play/standardActions';
import { parseActionPaid, type ActionPaid } from '../play/paid';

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

/** Ids of the creature type pictures */
const TYPE_ART = /^monster-[a-z]{2,20}$/;

export interface Revealed {
  ac: number;
  hp: number;
  hpMax: number;
}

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
  /** In the lobby, a player's character wants to flee (plan 20261220 phase 8); DM roles may answer with a pursuit */
  | { t: 'flee'; pid: string; on: boolean }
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

/** DC of the Constitution save after damage (SRD 5.2.1): 10 or half the damage, at most 30 */
export const concentrationDc = (damage: number) => Math.min(30, Math.max(10, Math.floor(damage / 2)));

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
const isExtraCost = (value: unknown): value is ExtraCost => value === 'bonus' || value === 'reaction';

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

/** What kind of action an option is */
export const actionKind = (option: AttackOption): 'attack' | 'save' | 'effect' => (option.save ? 'save' : option.effect ? 'effect' : 'attack');

/** Plaintext bytes of one event envelope (8 KiB of ciphertext minus the 16-byte GCM tag) */
export const EVENT_BYTES_MAX = 8176;
/** Bytes of list items one chunked event may carry, leaving room for the envelope */
const CHUNK_BYTES = 6000;

const utf8Length = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** UTF-8 bytes of an event's envelope as it is encrypted */
export const eventBytes = (event: PublicEvent | DmEvent): number => utf8Length({ v: EVENT_VERSION, event });

/** Why an outgoing event can't be sent, or null when every reader will accept it */
export function eventProblem(event: PublicEvent | DmEvent, scope: EventScope): 'invalid' | 'too-large' | null {
  if (eventBytes(event) > EVENT_BYTES_MAX) return 'too-large';
  return parseEventBody(JSON.parse(JSON.stringify({ v: EVENT_VERSION, event })), scope) ? null : 'invalid';
}

/** Items in chunks that stay below the size cap (one item per chunk at the least) */
function sizeChunks<T>(items: readonly T[]): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const item of items) {
    const bytes = utf8Length(item) + 1;
    if (current.length > 0 && size + bytes > CHUNK_BYTES) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += bytes;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/** Stats entries in events that stay below the size cap */
export const statsChunks = (entries: readonly StatsEntry[]): StatsEntry[][] => sizeChunks(entries);
/** Joining combatants in events that stay below the size cap (several join events add up) */
export const joinChunks = (combatants: readonly JoinedCombatant[]): JoinedCombatant[][] => sizeChunks(combatants);
/** Initiative rolls in events that stay below the size cap */
export const initChunks = (rolls: readonly InitEntry[]): InitEntry[][] => sizeChunks(rolls);

/** Damage as dice (`1d8+3`) or a fixed amount (`2`, Unarmed Strike) */
export function parseDamage(text: string): DiceFormula | null {
  const fixed = /^\d{1,3}$/.exec(text.trim());
  return fixed ? { terms: [], modifier: Number(text.trim()) } : parseDice(text);
}

/** The d20 that counts */
export const naturalOf = (mode: AttackMode, dice: readonly number[]) => (mode === 'advantage' ? Math.max(...dice) : mode === 'disadvantage' ? Math.min(...dice) : dice[0]);
export const attackTotal = (event: Pick<AttackEvent, 'mode' | 'dice' | 'mod'>) => naturalOf(event.mode, event.dice) + event.mod;
export const isCritical = (event: Pick<AttackEvent, 'mode' | 'dice'>) => naturalOf(event.mode, event.dice) === 20;
export const damageTotal = (event: Pick<AttackEvent, 'damage'>) => (event.damage ? Math.max(0, event.damage.dice.reduce((sum, die) => sum + die, 0) + event.damage.mod) : 0);

/**
 * Outcome against an armor class (SRD 5.2.1): a natural 20 always hits, a
 * natural 1 always misses, otherwise the total must reach the AC.
 */
export function attackOutcome(event: Pick<AttackEvent, 'mode' | 'dice' | 'mod'>, ac: number): 'hit' | 'miss' {
  const natural = naturalOf(event.mode, event.dice);
  if (natural === 20) return 'hit';
  if (natural === 1) return 'miss';
  return attackTotal(event) >= ac ? 'hit' : 'miss';
}

/** Damage an outcome applies */
export const outcomeAmount = (outcome: AttackOutcome, damage: number) => (outcome === 'hit' ? damage : outcome === 'half' ? Math.floor(damage / 2) : 0);

/** The total of a rolled formula, never below 0 */
export const rolledTotal = (rolled: RolledDice | null | undefined) => (rolled ? Math.max(0, rolled.dice.reduce((sum, die) => sum + die, 0) + rolled.mod) : 0);

/** Outcome of a target's part of a save action: a success halves or prevents, a failure takes it all */
export const saveOutcome = (total: number, dc: number, half: boolean, damage: number): AttackOutcome => (total >= dc ? (half && damage > 0 ? 'half' : 'none') : 'hit');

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

/** Highest event number an event may name (`pcundo`, `applied`) */
const SEQ_MAX = 1_000_000;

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
const RESOURCE_KEY_MAX = 160;
const RESOURCE_USES_MAX = 20;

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
  | RollEvent;

/** Hit points DM roles track for a monster or NPC */
export interface HitPoints {
  hp: number;
  hpMax: number;
  temp: number;
}

/** Applies one change; temporary hit points absorb damage first (SRD 5.2.1) */
export function applyHpChange(current: HitPoints | null, change: HpChange, amount: number): HitPoints | null {
  if (change === 'max') return { hpMax: amount, hp: current ? Math.min(amount, current.hp + Math.max(0, amount - current.hpMax)) : amount, temp: current?.temp ?? 0 };
  if (!current) return null;
  switch (change) {
    case 'damage': {
      const absorbed = Math.min(current.temp, amount);
      return { ...current, temp: current.temp - absorbed, hp: Math.max(0, current.hp - (amount - absorbed)) };
    }
    case 'heal':
      return { ...current, hp: Math.min(current.hpMax, current.hp + amount) };
    case 'temp':
      return { ...current, temp: amount };
  }
}

/**
 * What players see, derived from the hit points: unhurt at full, scratched
 * above half, bloodied above a quarter, nearly defeated above 0, defeated at 0.
 */
export function healthOf(hp: number, hpMax: number): HealthState {
  if (hp <= 0) return 'defeated';
  if (hp >= hpMax) return 'unhurt';
  if (hp * 2 > hpMax) return 'scratched';
  if (hp * 4 > hpMax) return 'bloodied';
  return 'nearly';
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

const PID = /^[a-z0-9]{1,16}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Unknown = Record<string, unknown>;
const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max;
export const isPid = (value: unknown): value is string => typeof value === 'string' && PID.test(value);
const isCondition = (value: unknown): value is ToggleCondition => (TOGGLE_CONDITIONS as readonly unknown[]).includes(value);
const only = (record: Unknown, keys: readonly string[]): boolean => Object.keys(record).every((key) => keys.includes(key));
const parseDeathSaves = (value: unknown): { successes: number; failures: number } | null =>
  isObject(value) && only(value, ['successes', 'failures']) && isInt(value.successes, 0, 3) && isInt(value.failures, 0, 3) ? { successes: value.successes, failures: value.failures } : null;

/** Strict parser of a combatant's picture; null when malformed */
export function parseCombatantImage(value: unknown): CombatantImage | null {
  if (!isObject(value)) return null;
  if ('srd' in value) {
    if (!only(value, ['srd', 'crop']) || !isSrdImagePath(value.srd)) return null;
    const crop = value.crop === undefined ? null : parseImageCrop(value.crop);
    if (value.crop !== undefined && !crop) return null;
    return { srd: value.srd, ...(crop ? { crop } : {}) };
  }
  if ('art' in value) return only(value, ['art']) && typeof value.art === 'string' && TYPE_ART.test(value.art) ? { art: value.art } : null;
  if (!only(value, ['portrait'])) return null;
  const portrait = parsePortraitRef(value.portrait);
  return portrait ? { portrait } : null;
}

function parseCombatant(value: unknown): JoinedCombatant | null {
  if (!isObject(value) || !only(value, ['pid', 'name', 'side', 'kind', 'characterId', 'surprised', 'image', 'hidden', 'creatureType'])) return null;
  const { pid, name, side, kind, characterId, surprised, hidden, creatureType } = value;
  if (hidden !== undefined && (hidden !== true || kind === 'pc' || name !== '')) return null;
  // Only hidden opponents carry a creature type, and then at most its own fog picture
  if (creatureType !== undefined && (!hidden || !(CREATURE_TYPES as readonly unknown[]).includes(creatureType))) return null;
  if (hidden && value.image !== undefined && (!isObject(value.image) || value.image.art !== `monster-${String(creatureType)}`)) return null;
  if (!isPid(pid) || (!hidden && !isText(name, COMBATANT_NAME_MAX))) return null;
  if (!(ENCOUNTER_SIDES as readonly unknown[]).includes(side) || !(COMBATANT_KINDS as readonly unknown[]).includes(kind)) return null;
  if (characterId !== undefined && (kind !== 'pc' || typeof characterId !== 'string' || !UUID.test(characterId))) return null;
  if (surprised !== undefined && surprised !== true) return null;
  // Player characters carry no picture: their card's portrait shows
  const image = value.image === undefined ? null : kind === 'pc' ? null : parseCombatantImage(value.image);
  if (value.image !== undefined && !image) return null;
  return {
    pid,
    name: name as string,
    side: side as EncounterSide,
    kind: kind as CombatantKind,
    ...(characterId !== undefined ? { characterId: characterId as string } : {}),
    ...(surprised ? { surprised: true } : {}),
    ...(image ? { image } : {}),
    ...(hidden ? { hidden: true as const } : {}),
    ...(creatureType !== undefined ? { creatureType: creatureType as CreatureType } : {}),
  };
}

/** The value is one of the dice plus the modifier (values set by hand are shaped the same way) */
function parseInitEntry(value: unknown): InitEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'value', 'dice', 'mod'])) return null;
  const { pid, dice, mod } = value;
  if (!isPid(pid) || !isInt(mod, -10, 40) || !isInt(value.value, -9, 60)) return null;
  if (!Array.isArray(dice) || dice.length < 1 || dice.length > 2 || !dice.every((die) => isInt(die, 1, 20))) return null;
  if (!dice.some((die) => die + mod === value.value)) return null;
  return { pid, value: value.value as number, dice: dice as number[], mod };
}

export function parseAttackOption(value: unknown): AttackOption | null {
  if (!isObject(value) || !only(value, ['name', 'toHit', 'damage', 'save', 'condition', 'effect', 'heal', 'concentration', 'ranged', 'cost', 'mastery']) || !isText(value.name, ATTACK_NAME_MAX) || !isInt(value.toHit, -10, 30)) return null;
  if (value.damage !== null && (typeof value.damage !== 'string' || !parseDamage(value.damage))) return null;
  let save: AttackOption['save'];
  if (value.save !== undefined) {
    const raw = value.save;
    if (!isObject(raw) || !only(raw, ['ability', 'dc', 'half']) || !isAbility(raw.ability) || !isInt(raw.dc, 1, 40) || typeof raw.half !== 'boolean') return null;
    save = { ability: raw.ability, dc: raw.dc, half: raw.half };
  }
  if (value.condition !== undefined && !isCondition(value.condition)) return null;
  if (value.effect !== undefined && (value.effect !== true || save)) return null;
  if (value.heal !== undefined && (value.effect !== true || typeof value.heal !== 'string' || !parseDamage(value.heal))) return null;
  if (value.concentration !== undefined && value.concentration !== true) return null;
  if (value.ranged !== undefined && (value.ranged !== true || save || value.effect !== undefined)) return null;
  if (value.cost !== undefined && !isExtraCost(value.cost)) return null;
  const mastery = WEAPON_MASTERIES.find((item) => item === value.mastery);
  if (value.mastery !== undefined && (!mastery || save || value.effect !== undefined)) return null;
  return {
    name: value.name,
    toHit: value.toHit,
    damage: value.damage as string | null,
    ...(save ? { save } : {}),
    ...(value.condition !== undefined ? { condition: value.condition as ToggleCondition } : {}),
    ...(value.effect ? { effect: true as const } : {}),
    ...(value.heal !== undefined ? { heal: value.heal as string } : {}),
    ...(value.concentration ? { concentration: true as const } : {}),
    ...(value.ranged ? { ranged: true as const } : {}),
    ...(isExtraCost(value.cost) ? { cost: value.cost } : {}),
    ...(mastery ? { mastery } : {}),
  };
}

const isAbility = (value: unknown): value is Ability => (ABILITIES as readonly unknown[]).includes(value);

function parseResourceEntry(value: unknown): ResourceEntry | null {
  if (!isObject(value) || !only(value, ['key', 'name', 'max', 'reset', 'min', 'spent']) || !isText(value.key, RESOURCE_KEY_MAX)) return null;
  if (!isInt(value.max, 1, RESOURCE_USES_MAX) || !(RESOURCE_RESETS as readonly unknown[]).includes(value.reset)) return null;
  if (value.name !== undefined && !isText(value.name, ATTACK_NAME_MAX)) return null;
  if (value.reset === 'recharge' ? !isInt(value.min, 2, 6) : value.min !== undefined) return null;
  if (value.spent !== undefined && !isInt(value.spent, 1, value.max as number)) return null;
  return {
    key: value.key,
    ...(value.name !== undefined ? { name: value.name as string } : {}),
    max: value.max as number,
    reset: value.reset as ResourceReset,
    ...(value.min !== undefined ? { min: value.min as number } : {}),
    ...(value.spent !== undefined ? { spent: value.spent as number } : {}),
  };
}

function parseStatsEntry(value: unknown): StatsEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'ac', 'hpMax', 'initMod', 'attacks', 'conSave', 'saves', 'multi', 'hp', 'temp', 'npcId', 'resources', 'source', 'chase', 'name', 'image']) || !isPid(value.pid) || !isInt(value.initMod, -10, 30)) return null;
  if (value.name !== undefined && !isText(value.name, COMBATANT_NAME_MAX)) return null;
  const image = value.image === undefined ? null : parseCombatantImage(value.image);
  if (value.image !== undefined && !image) return null;
  if (value.saves !== undefined && (!isObject(value.saves) || !Object.entries(value.saves).every(([key, bonus]) => isAbility(key) && isInt(bonus, -10, 30)))) return null;
  if (value.multi !== undefined && (!Array.isArray(value.multi) || value.multi.length === 0 || value.multi.length > MULTIATTACK_MAX || !value.multi.every((name) => isText(name, ATTACK_NAME_MAX)))) return null;
  if (value.source !== undefined && (typeof value.source !== 'string' || !STATS_SOURCE.test(value.source))) return null;
  if (value.conSave !== undefined && !isInt(value.conSave, -10, 30)) return null;
  if (value.chase !== undefined && !isChase(value.chase)) return null;
  if (value.ac !== null && !isInt(value.ac, 0, 50)) return null;
  if (value.hpMax !== null && !isInt(value.hpMax, 1, 10_000)) return null;
  if (value.hp !== undefined && (value.hpMax === null || !isInt(value.hp, 0, (value.hpMax as number) - 1))) return null;
  if (value.temp !== undefined && !isInt(value.temp, 1, 10_000)) return null;
  if (value.npcId !== undefined && (typeof value.npcId !== 'string' || !UUID.test(value.npcId))) return null;
  let resources: ResourceEntry[] | undefined;
  if (value.resources !== undefined) {
    if (!Array.isArray(value.resources) || value.resources.length === 0 || value.resources.length > RESOURCES_MAX) return null;
    const parsed = value.resources.map(parseResourceEntry);
    if (parsed.some((item) => item === null) || new Set(parsed.map((item) => item?.key)).size !== parsed.length) return null;
    resources = parsed as ResourceEntry[];
  }
  let attacks: AttackOption[] | undefined;
  if (value.attacks !== undefined) {
    if (!Array.isArray(value.attacks) || value.attacks.length === 0 || value.attacks.length > ATTACK_OPTIONS_MAX) return null;
    const parsed = value.attacks.map(parseAttackOption);
    if (parsed.some((item) => item === null)) return null;
    attacks = parsed as AttackOption[];
  }
  return {
    pid: value.pid,
    ac: value.ac as number | null,
    hpMax: value.hpMax as number | null,
    initMod: value.initMod,
    ...(attacks ? { attacks } : {}),
    ...(value.conSave !== undefined ? { conSave: value.conSave as number } : {}),
    ...(value.saves !== undefined ? { saves: value.saves as Partial<Record<Ability, number>> } : {}),
    ...(value.multi !== undefined ? { multi: value.multi as string[] } : {}),
    ...(value.hp !== undefined ? { hp: value.hp as number } : {}),
    ...(value.temp !== undefined ? { temp: value.temp as number } : {}),
    ...(value.npcId !== undefined ? { npcId: value.npcId as string } : {}),
    ...(resources ? { resources } : {}),
    ...(value.source !== undefined ? { source: value.source as string } : {}),
    ...(value.chase !== undefined ? { chase: value.chase as ChaseValues } : {}),
    ...(value.name !== undefined ? { name: value.name as string } : {}),
    ...(image ? { image } : {}),
  };
}

const isXpValue = (value: unknown): value is number => isInt(value, 0, XP_MAX);

function parseRewardGroup(value: unknown): RewardGroup | null {
  if (!isObject(value) || !only(value, ['pids', 'loot', 'xp'])) return null;
  if (!Array.isArray(value.pids) || value.pids.length === 0 || value.pids.length > 20 || !value.pids.every(isPid)) return null;
  const loot = value.loot === undefined ? undefined : parseLootLines(value.loot);
  if (loot === null || (loot && loot.length > REWARD_LINES_MAX) || (value.xp !== undefined && !isXpValue(value.xp))) return null;
  return { pids: value.pids as string[], ...(loot ? { loot } : {}), ...(value.xp !== undefined ? { xp: value.xp as number } : {}) };
}

export function parseRewardPlan(value: unknown): RewardPlan | null {
  if (!isObject(value) || !only(value, ['t', 'mode', 'groups', 'items', 'coins', 'xp'])) return null;
  if (!(LOOT_MODES as readonly unknown[]).includes(value.mode)) return null;
  if (!Array.isArray(value.groups) || value.groups.length > REWARD_GROUPS_MAX) return null;
  const groups = value.groups.map(parseRewardGroup);
  if (groups.some((group) => group === null)) return null;
  const items = value.items === undefined ? undefined : parseLootLines(value.items);
  const coins = value.coins === undefined ? undefined : parseCoins(value.coins);
  if (items === null || coins === null || (value.xp !== undefined && !isXpValue(value.xp))) return null;
  return {
    mode: value.mode as LootMode,
    groups: groups as RewardGroup[],
    ...(items ? { items } : {}),
    ...(coins ? { coins } : {}),
    ...(value.xp !== undefined ? { xp: value.xp as number } : {}),
  };
}

const STATS_SOURCE = /^(?:srd:[a-z0-9]+(?:-[a-z0-9]+)*|creature:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** A rolled formula: the dice must match it (twice the dice on a critical hit) */
/** One d20, or two with advantage or disadvantage */
const isD20s = (dice: unknown, mode: unknown): dice is number[] =>
  (ROLL_MODES as readonly unknown[]).includes(mode) && Array.isArray(dice) && dice.length === (mode === 'normal' ? 1 : 2) && dice.every((die) => isInt(die, 1, 20));

function parseMove(value: Record<string, unknown>): MoveEvent | null {
  if (!only(value, ['t', 'pid', 'round', 'move', 'mode', 'dice', 'mod', 'perception', 'speed', 'con']) || !isPid(value.pid) || !isInt(value.round, 1, 1000) || !isInt(value.mod, -30, 30)) return null;
  if (!(PURSUIT_MOVES as readonly unknown[]).includes(value.move) || !isD20s(value.dice, value.mode)) return null;
  if (value.perception !== undefined && !isInt(value.perception, 0, 40)) return null;
  if (value.speed !== undefined && !isInt(value.speed, 0, 300)) return null;
  let con: MoveEvent['con'];
  if (value.con !== undefined) {
    if (!isObject(value.con) || !only(value.con, ['dice', 'mod']) || !isD20s(value.con.dice, 'normal') || !isInt(value.con.mod, -30, 30)) return null;
    con = { dice: value.con.dice, mod: value.con.mod };
  }
  return {
    t: 'move',
    pid: value.pid,
    round: value.round,
    move: value.move as PursuitMove,
    mode: value.mode as AttackMode,
    dice: value.dice,
    mod: value.mod,
    ...(value.perception !== undefined ? { perception: value.perception as number } : {}),
    ...(value.speed !== undefined ? { speed: value.speed as number } : {}),
    ...(con ? { con } : {}),
  };
}

function parseRolled(value: unknown, factor = 1): RolledDice | null {
  if (!isObject(value) || !only(value, ['formula', 'dice', 'mod']) || typeof value.formula !== 'string') return null;
  const formula = parseDamage(value.formula);
  if (!formula || !isInt(value.mod, -30, 300) || value.mod !== formula.modifier) return null;
  const sides = formula.terms.flatMap((term) => Array.from({ length: term.count * factor }, () => term.sides));
  if (!Array.isArray(value.dice) || value.dice.length !== sides.length || !value.dice.every((die, index) => isInt(die, 1, sides[index]))) return null;
  return { formula: value.formula, dice: value.dice as number[], mod: value.mod };
}

const isLevel = (value: unknown) => value === undefined || isInt(value, 1, 9);
const isConc = (value: unknown) => value === undefined || value === true;
const isCost = (value: unknown) => value === undefined || isExtraCost(value);
const extras = (value: Unknown): { level?: number; conc?: true; cost?: ExtraCost; paid?: ActionPaid } => {
  const paid = value.paid === undefined ? null : parseActionPaid(value.paid);
  return {
    ...(value.level !== undefined ? { level: value.level as number } : {}),
    ...(value.conc ? { conc: true as const } : {}),
    ...(isExtraCost(value.cost) ? { cost: value.cost } : {}),
    ...(paid ? { paid } : {}),
  };
};

/** An optional cost an action event names (S1) */
const isPaid = (value: unknown): boolean => value === undefined || parseActionPaid(value) !== null;

function parseTargets(value: unknown, max = ACTION_TARGETS_MAX): string[] | null {
  if (!Array.isArray(value) || value.length > max || !value.every(isPid)) return null;
  return new Set(value).size === value.length ? (value as string[]) : null;
}

function parseAttack(value: Unknown): AttackEvent | null {
  if (!only(value, ['t', 'pid', 'target', 'name', 'mode', 'dice', 'mod', 'damage', 'later', 'level', 'conc', 'cost', 'ranged', 'more', 'paid']) || !isPaid(value.paid)) return null;
  const { pid, target, name, mode, dice, mod, damage, later } = value;
  if ((value.ranged !== undefined && value.ranged !== true) || (value.more !== undefined && value.more !== true)) return null;
  if (!isPid(pid) || !isPid(target) || !isText(name, ATTACK_NAME_MAX) || !(ROLL_MODES as readonly unknown[]).includes(mode) || !isInt(mod, -10, 30)) return null;
  if (!isLevel(value.level) || !isConc(value.conc) || !isCost(value.cost)) return null;
  const count = mode === 'normal' ? 1 : 2;
  if (!Array.isArray(dice) || dice.length !== count || !dice.every((die) => isInt(die, 1, 20))) return null;
  const attackMode = mode as AttackMode;
  const base = { t: 'attack' as const, pid, target, name, mode: attackMode, dice: dice as number[], mod, ...extras(value), ...(value.ranged ? { ranged: true as const } : {}), ...(value.more ? { more: true as const } : {}) };
  if (later !== undefined) return damage === null && typeof later === 'string' && later.length <= 40 && parseDamage(later) ? { ...base, damage: null, later } : null;
  if (damage === null) return { ...base, damage: null };
  const rolled = parseRolled(damage, naturalOf(attackMode, dice as number[]) === 20 ? 2 : 1);
  return rolled ? { ...base, damage: rolled } : null;
}

function parseSaveAction(value: Unknown): SaveActionEvent | null {
  if (!only(value, ['t', 'pid', 'targets', 'name', 'ability', 'dc', 'half', 'damage', 'condition', 'level', 'conc', 'cost', 'paid']) || !isPaid(value.paid)) return null;
  const targets = parseTargets(value.targets);
  if (!isPid(value.pid) || !targets || targets.length === 0 || !isText(value.name, ATTACK_NAME_MAX) || !isAbility(value.ability) || !isInt(value.dc, 1, 40) || typeof value.half !== 'boolean') return null;
  if (!isLevel(value.level) || !isConc(value.conc) || !isCost(value.cost) || (value.condition !== undefined && !isCondition(value.condition))) return null;
  const damage = value.damage === null ? null : parseRolled(value.damage);
  if (value.damage !== null && !damage) return null;
  return {
    t: 'saveact',
    pid: value.pid,
    targets,
    name: value.name,
    ability: value.ability,
    dc: value.dc,
    half: value.half,
    damage,
    ...(value.condition !== undefined ? { condition: value.condition as ToggleCondition } : {}),
    ...extras(value),
  };
}

function parseEffect(value: Unknown): EffectEvent | null {
  if (!only(value, ['t', 'pid', 'targets', 'name', 'heal', 'damage', 'level', 'conc', 'cost', 'paid']) || !isPaid(value.paid)) return null;
  const targets = parseTargets(value.targets);
  if (!isPid(value.pid) || !targets || !isText(value.name, ATTACK_NAME_MAX) || !isLevel(value.level) || !isConc(value.conc) || !isCost(value.cost)) return null;
  const heal = value.heal === undefined ? undefined : parseRolled(value.heal);
  const damage = value.damage === undefined ? undefined : parseRolled(value.damage);
  if (heal === null || damage === null || (heal && damage)) return null;
  // Healing or damage needs targets; a spell that only starts concentration may have none
  if ((heal || damage) && targets.length === 0) return null;
  return { t: 'effect', pid: value.pid, targets, name: value.name, ...(heal ? { heal } : {}), ...(damage ? { damage } : {}), ...extras(value) };
}

function parseRoll(value: Unknown): RollEvent | null {
  if (!only(value, ['t', 'label', 'roll', 'pid']) || !isText(value.label, ROLL_LABEL_MAX) || (value.pid !== undefined && !isPid(value.pid))) return null;
  const roll = parseRolled(value.roll);
  return roll ? { t: 'roll', label: value.label, roll, ...(value.pid !== undefined ? { pid: value.pid as string } : {}) } : null;
}

/** A rolled formula as events carry it, checked as readers check it; null when it doesn't fit */
export const parseRolledDice = (value: unknown): RolledDice | null => parseRolled(value);

function parseAct(value: Unknown): ActEvent | null {
  if (!only(value, ['t', 'pid', 'action', 'target', 'cost', 'paid']) || !isPaid(value.paid) || !isPid(value.pid) || !isActAction(value.action)) return null;
  if (value.target !== undefined && (!isPid(value.target) || !ACT_TARGETED.includes(value.action))) return null;
  if (value.cost !== undefined && value.cost !== 'bonus') return null;
  const paid = value.paid === undefined ? null : parseActionPaid(value.paid);
  return { t: 'act', pid: value.pid, action: value.action, ...(value.target !== undefined ? { target: value.target as string } : {}), ...(value.cost ? { cost: 'bonus' as const } : {}), ...(paid ? { paid } : {}) };
}

export function parsePublicEvent(value: unknown): PublicEvent | null {
  if (!isObject(value)) return null;
  switch (value.t) {
    case 'start':
      return only(value, ['t', 'title']) && isText(value.title, TITLE_MAX) ? { t: 'start', title: value.title } : null;
    case 'brief': {
      if (!only(value, ['t', 'description', 'place', 'difficulty'])) return null;
      if (value.description !== undefined && !isText(value.description, ENCOUNTER_DESCRIPTION_MAX)) return null;
      if (value.place !== undefined && !isText(value.place, PLACE_MAX)) return null;
      if (value.difficulty !== undefined && !(DIFFICULTIES as readonly unknown[]).includes(value.difficulty)) return null;
      return {
        t: 'brief',
        ...(value.description !== undefined ? { description: value.description as string } : {}),
        ...(value.place !== undefined ? { place: value.place as string } : {}),
        ...(value.difficulty !== undefined ? { difficulty: value.difficulty as Difficulty } : {}),
      };
    }
    case 'story': {
      const slides = only(value, ['t', 'slides']) ? parseSlides(value.slides) : null;
      return slides ? { t: 'story', slides } : null;
    }
    case 'join': {
      if (!only(value, ['t', 'combatants']) || !Array.isArray(value.combatants) || value.combatants.length === 0 || value.combatants.length > COMBATANTS_MAX) return null;
      const combatants = value.combatants.map(parseCombatant);
      if (combatants.some((item) => item === null)) return null;
      const list = combatants as JoinedCombatant[];
      return new Set(list.map((item) => item.pid)).size === list.length ? { t: 'join', combatants: list } : null;
    }
    case 'leave':
    case 'hide':
      return only(value, ['t', 'pid']) && isPid(value.pid) ? { t: value.t, pid: value.pid } : null;
    case 'unveil': {
      if (!only(value, ['t', 'pid', 'name', 'image']) || !isPid(value.pid) || !isText(value.name, COMBATANT_NAME_MAX)) return null;
      if (value.image === undefined) return { t: 'unveil', pid: value.pid, name: value.name };
      const image = parseCombatantImage(value.image);
      return image ? { t: 'unveil', pid: value.pid, name: value.name, image } : null;
    }
    case 'look': {
      if (!only(value, ['t', 'pid', 'image']) || !isPid(value.pid)) return null;
      if (value.image === null) return { t: 'look', pid: value.pid, image: null };
      const image = parseCombatantImage(value.image);
      return image ? { t: 'look', pid: value.pid, image } : null;
    }
    case 'init': {
      if (!only(value, ['t', 'pid', 'value', 'dice', 'mod'])) return null;
      const entry = parseInitEntry({ pid: value.pid, value: value.value, dice: value.dice, mod: value.mod });
      return entry ? { t: 'init', ...entry } : null;
    }
    case 'inits': {
      if (!only(value, ['t', 'rolls']) || !Array.isArray(value.rolls) || value.rolls.length === 0 || value.rolls.length > COMBATANTS_MAX) return null;
      const rolls = value.rolls.map(parseInitEntry);
      return rolls.every((item) => item !== null) ? { t: 'inits', rolls: rolls as InitEntry[] } : null;
    }
    case 'order': {
      if (!only(value, ['t', 'pids']) || !Array.isArray(value.pids) || value.pids.length > COMBATANTS_MAX || !value.pids.every(isPid)) return null;
      return new Set(value.pids).size === value.pids.length ? { t: 'order', pids: value.pids as string[] } : null;
    }
    case 'turn':
      return only(value, ['t', 'pid', 'round']) && isPid(value.pid) && isInt(value.round, 1, 10_000) ? { t: 'turn', pid: value.pid, round: value.round } : null;
    case 'health':
      return only(value, ['t', 'pid', 'state']) && isPid(value.pid) && (HEALTH_STATES as readonly unknown[]).includes(value.state)
        ? { t: 'health', pid: value.pid, state: value.state as HealthState }
        : null;
    case 'reveal':
      return only(value, ['t', 'pid', 'ac', 'hp', 'hpMax']) && isPid(value.pid) && isInt(value.ac, 0, 50) && isInt(value.hpMax, 1, 10_000) && isInt(value.hp, 0, value.hpMax as number)
        ? { t: 'reveal', pid: value.pid, ac: value.ac as number, hp: value.hp as number, hpMax: value.hpMax as number }
        : null;
    case 'pchp':
      if (!only(value, ['t', 'pid', 'change', 'amount', 'critical', 'lower']) || !isPid(value.pid) || !(PC_HP_CHANGES as readonly unknown[]).includes(value.change)) return null;
      if (!isInt(value.amount, value.change === 'temp' ? 0 : 1, HP_MAX) || (value.critical !== undefined && (value.critical !== true || value.change !== 'damage'))) return null;
      if (value.lower !== undefined && (value.lower !== true || value.change !== 'revive')) return null;
      return { t: 'pchp', pid: value.pid, change: value.change as PcHpChange, amount: value.amount, ...(value.critical ? { critical: true as const } : {}), ...(value.lower ? { lower: true as const } : {}) };
    case 'pcset': {
      if (!only(value, ['t', 'pid', 'hp', 'temp', 'deathSaves', 'lower']) || !isPid(value.pid) || !isInt(value.hp, 0, HP_MAX)) return null;
      if ((value.temp !== undefined && !isInt(value.temp, 0, HP_MAX)) || (value.lower !== undefined && value.lower !== true)) return null;
      const saves = value.deathSaves === undefined ? undefined : parseDeathSaves(value.deathSaves);
      if (saves === null) return null;
      return { t: 'pcset', pid: value.pid, hp: value.hp, ...(value.temp !== undefined ? { temp: value.temp as number } : {}), ...(saves ? { deathSaves: saves } : {}), ...(value.lower ? { lower: true as const } : {}) };
    }
    case 'pcundo':
    case 'withdraw':
      return only(value, ['t', 'event']) && isInt(value.event, 1, SEQ_MAX) ? { t: value.t, event: value.event } : null;
    case 'pcstate': {
      if (!only(value, ['t', 'pid', 'hp', 'hpMax', 'temp', 'dying', 'dead', 'conditions', 'deathSaves', 'applied']) || !isPid(value.pid)) return null;
      if (value.applied !== undefined && !isInt(value.applied, 0, SEQ_MAX)) return null;
      if (!isInt(value.hpMax, 1, HP_MAX) || !isInt(value.hp, 0, value.hpMax as number) || !isInt(value.temp, 0, HP_MAX) || typeof value.dying !== 'boolean' || typeof value.dead !== 'boolean') return null;
      const { conditions, deathSaves } = value;
      if (!Array.isArray(conditions) || !conditions.every(isCondition) || new Set(conditions).size !== conditions.length) return null;
      const saves = parseDeathSaves(deathSaves);
      if (!saves) return null;
      return {
        t: 'pcstate',
        pid: value.pid,
        ...(value.applied !== undefined ? { applied: value.applied as number } : {}),
        hp: value.hp as number,
        hpMax: value.hpMax as number,
        temp: value.temp as number,
        dying: value.dying,
        dead: value.dead,
        conditions: conditions as ToggleCondition[],
        deathSaves: saves,
      };
    }
    case 'cond':
      return only(value, ['t', 'pid', 'condition', 'on']) && isPid(value.pid) && isCondition(value.condition) && typeof value.on === 'boolean'
        ? { t: 'cond', pid: value.pid, condition: value.condition, on: value.on }
        : null;
    case 'conc':
      return only(value, ['t', 'pid', 'on']) && isPid(value.pid) && typeof value.on === 'boolean' ? { t: 'conc', pid: value.pid, on: value.on } : null;
    case 'concsave': {
      if (!only(value, ['t', 'pid', 'dc', 'mode', 'dice', 'mod']) || !isPid(value.pid) || !isInt(value.dc, 10, 30) || !isInt(value.mod, -10, 30)) return null;
      if (!(ROLL_MODES as readonly unknown[]).includes(value.mode)) return null;
      const count = value.mode === 'normal' ? 1 : 2;
      if (!Array.isArray(value.dice) || value.dice.length !== count || !value.dice.every((die) => isInt(die, 1, 20))) return null;
      return { t: 'concsave', pid: value.pid, dc: value.dc, mode: value.mode as AttackMode, dice: value.dice as number[], mod: value.mod };
    }
    case 'deathsave':
      return only(value, ['t', 'pid', 'die']) && isPid(value.pid) && isInt(value.die, 1, 20) ? { t: 'deathsave', pid: value.pid, die: value.die } : null;
    case 'attack':
      return parseAttack(value);
    case 'saveact':
      return parseSaveAction(value);
    case 'effect':
      return parseEffect(value);
    case 'act':
      return parseAct(value);
    case 'roll':
      return parseRoll(value);
    case 'save': {
      if (!only(value, ['t', 'act', 'pid', 'mode', 'dice', 'mod']) || !isInt(value.act, 1, 1_000_000) || !isPid(value.pid) || !(ROLL_MODES as readonly unknown[]).includes(value.mode) || !isInt(value.mod, -10, 30)) return null;
      const count = value.mode === 'normal' ? 1 : 2;
      if (!Array.isArray(value.dice) || value.dice.length !== count || !value.dice.every((die) => isInt(die, 1, 20))) return null;
      return { t: 'save', act: value.act, pid: value.pid, mode: value.mode as AttackMode, dice: value.dice as number[], mod: value.mod };
    }
    case 'resolve':
      if (!only(value, ['t', 'attack', 'target', 'outcome', 'amount', 'override']) || !isInt(value.attack, 1, 1_000_000) || !(ATTACK_OUTCOMES as readonly unknown[]).includes(value.outcome)) return null;
      if (value.target !== undefined && !isPid(value.target)) return null;
      if (!isInt(value.amount, 0, HP_MAX) || (value.override !== undefined && value.override !== true)) return null;
      return { t: 'resolve', attack: value.attack, ...(value.target !== undefined ? { target: value.target as string } : {}), outcome: value.outcome as AttackOutcome, amount: value.amount, ...(value.override ? { override: true as const } : {}) };
    case 'dmg': {
      if (!only(value, ['t', 'attack', 'target', 'damage']) || !isInt(value.attack, 1, 1_000_000) || !isPid(value.target)) return null;
      // One set of dice, or two on a Critical Hit; the state checks which one the attack allows
      const damage = parseRolled(value.damage) ?? parseRolled(value.damage, 2);
      return damage ? { t: 'dmg', attack: value.attack, target: value.target, damage } : null;
    }
    case 'reroll':
      if (!only(value, ['t', 'attack', 'target', 'pid', 'die', 'keep']) || !isInt(value.attack, 1, 1_000_000) || !isPid(value.target) || !isPid(value.pid) || !isInt(value.die, 1, 20)) return null;
      if (!(REROLL_KEEPS_IN_EVENTS as readonly unknown[]).includes(value.keep)) return null;
      return { t: 'reroll', attack: value.attack, target: value.target, pid: value.pid, die: value.die, keep: value.keep as RerollEvent['keep'] };
    case 'chase':
      return only(value, ['t', 'quarry', 'lead', 'strainFrom']) && (PURSUIT_QUARRIES as readonly unknown[]).includes(value.quarry) && isLead(value.lead) && isStrainFrom(value.strainFrom)
        ? { t: 'chase', quarry: value.quarry as PursuitQuarry, lead: value.lead, strainFrom: value.strainFrom }
        : null;
    case 'move':
      return parseMove(value);
    case 'chaseround':
      if (!only(value, ['t', 'round', 'lead', 'hidden']) || !isInt(value.round, 1, 1000) || !isInt(value.lead, 0, LEAD_MAX) || (value.hidden !== undefined && value.hidden !== true)) return null;
      return { t: 'chaseround', round: value.round, lead: value.lead, ...(value.hidden ? { hidden: true as const } : {}) };
    case 'chaseoff':
      return only(value, ['t']) ? { t: 'chaseoff' } : null;
    case 'giveup':
      return only(value, ['t', 'pid', 'on']) && isPid(value.pid) && typeof value.on === 'boolean' ? { t: 'giveup', pid: value.pid, on: value.on } : null;
    case 'flee':
      return only(value, ['t', 'pid', 'on']) && isPid(value.pid) && typeof value.on === 'boolean' ? { t: 'flee', pid: value.pid, on: value.on } : null;
    case 'end':
      if (!only(value, ['t', 'result', 'xp'])) return null;
      if (value.result !== undefined && !(ENCOUNTER_RESULTS as readonly unknown[]).includes(value.result)) return null;
      if (value.xp !== undefined && !isInt(value.xp, 0, XP_MAX)) return null;
      return { t: 'end', ...(value.result !== undefined ? { result: value.result as EncounterResult } : {}), ...(value.xp !== undefined ? { xp: value.xp } : {}) };
    default:
      return null;
  }
}

export function parseDmEvent(value: unknown): DmEvent | null {
  if (!isObject(value)) return null;
  if (value.t === 'stats') {
    if (!only(value, ['t', 'entries']) || !Array.isArray(value.entries) || value.entries.length === 0 || value.entries.length > COMBATANTS_MAX) return null;
    const entries = value.entries.map(parseStatsEntry);
    return entries.every((item) => item !== null) ? { t: 'stats', entries: entries as StatsEntry[] } : null;
  }
  if (value.t === 'notes') return only(value, ['t', 'text']) && isText(value.text, 4000) ? { t: 'notes', text: value.text } : null;
  if (value.t === 'reward') {
    const plan = parseRewardPlan(value);
    return plan ? { t: 'reward', ...plan } : null;
  }
  if (value.t === 'use') {
    return only(value, ['t', 'pid', 'key', 'delta']) && isPid(value.pid) && isText(value.key, RESOURCE_KEY_MAX) && (value.delta === 1 || value.delta === -1)
      ? { t: 'use', pid: value.pid, key: value.key, delta: value.delta }
      : null;
  }
  if (value.t === 'recharge') {
    return only(value, ['t', 'pid', 'key', 'die']) && isPid(value.pid) && isText(value.key, RESOURCE_KEY_MAX) && isInt(value.die, 1, 6)
      ? { t: 'recharge', pid: value.pid, key: value.key, die: value.die }
      : null;
  }
  if (value.t === 'roll') return parseRoll(value);
  if (value.t === 'hp') {
    if (!only(value, ['t', 'pid', 'change', 'amount']) || !isPid(value.pid) || !(HP_CHANGES as readonly unknown[]).includes(value.change)) return null;
    const min = value.change === 'max' ? 1 : value.change === 'temp' ? 0 : 1;
    return isInt(value.amount, min, HP_MAX) ? { t: 'hp', pid: value.pid, change: value.change as HpChange, amount: value.amount } : null;
  }
  return null;
}

/** Validates a decrypted envelope for its scope; null when it doesn't parse */
export function parseEventBody(value: unknown, scope: EventScope): PublicEvent | DmEvent | null {
  if (!isObject(value) || value.v !== EVENT_VERSION || !only(value, ['v', 'event'])) return null;
  return scope === 'all' ? parsePublicEvent(value.event) : parseDmEvent(value.event);
}

/** A short random id for a combatant */
export function newPid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join('');
}

/** A fair d6 (crypto.getRandomValues, no modulo bias) */
export function rollD6(): number {
  const buffer = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < 252) return (buffer[0] % 6) + 1;
  }
}

/** A fair d20 (crypto.getRandomValues, no modulo bias) */
export function rollD20(): number {
  const buffer = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < 240) return (buffer[0] % 20) + 1;
  }
}

export interface InitiativeRoll {
  dice: number[];
  mod: number;
  value: number;
}

/** Initiative roll: two d20 with disadvantage (surprised), the lower one counts */
export function rollInitiative(mod: number, surprised = false): InitiativeRoll {
  const dice = surprised ? [rollD20(), rollD20()] : [rollD20()];
  return { dice, mod, value: Math.min(...dice) + mod };
}

/** A value a DM role sets by hand, shaped as a die plus a modifier */
export function manualInitiative(value: number): InitiativeRoll {
  const die = Math.min(20, Math.max(1, value));
  return { dice: [die], mod: value - die, value };
}
