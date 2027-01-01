/**
 * Play state of a character: everything that changes at the table (hit
 * points, death saves, expended spell slots, hit dice, feature uses,
 * Heroic Inspiration, conditions, Exhaustion and the player's own notes).
 *
 * It is stored as its own encrypted section `state`, never in `sheet`, so
 * playing doesn't change the sheet a DM approved. The state stores what was
 * spent, not what is left: when the sheet changes (level up, new class), the
 * limits come from the new sheet and the spent amounts are clamped to them.
 *
 * All operations are pure and return a new state.
 */
import { itemChargeResources } from './itemCharges';
import type { RulesContent } from '../rules/srd521/content';
import type { CharacterSheet, FreeCast } from '../rules/srd521/types';
import type { LocalizedText } from '../srd/content';
import type { CounterRecharge } from '../srd/schema';
import { EXHAUSTION_MAX, TOGGLE_CONDITIONS, type ToggleCondition } from './conditions';
import { emptyCompanionPlay, isUntouched, parseCompanionPlay, restCompanion, type CompanionPlay } from './companions';
import { COMPANION_LIMITS, isCompanionId } from '../rules/srd521/companions';
import { parseRestBase, parseRestChoices, type RestBase } from '../rules/srd521/parse';
import { SPELL_LEVELS, type ActionPaid } from './paid';
import { parseEquipped, stowFuel, type Equipped } from './equipment';
import { parsePacks, type Packs } from './packs';
import { endDay, foodSaveExhaustion, parseLiquids, parseSustenance, type DayEnd, type Sustenance } from './sustenance';
import { addSummon, parseSummons, renameSummon, SUMMON_LIMITS, type Summon, type SummonSpell } from './summons';
import { clip, hasOnly, isObject, isUuid } from '../validate';
import { parseEncounterTrack, type EncounterTrack } from './encounterTrack';

export const PLAY_STATE_VERSION = 1;

export const PLAY_LIMITS = { hitPoints: 9999 } as const;

/** The running encounter booked into a play state: last event and, from S4 on, the hit point track */
export interface EncounterMarker {
  id: string;
  seq: number;
  track?: EncounterTrack;
}

/** Another open fight booked into a play state: its last event */
export interface BookedFight {
  id: string;
  seq: number;
}

/** Fights remembered beside the one booked last: as many as a campaign may pause */
export const FIGHTS_MAX = 10;

/** The choices after a rest that still wait for the player; `before`: the changed picks at that rest, which limits count from */
export interface RestWindow {
  rest: 'short' | 'long';
  before?: Record<string, string[]>;
  /** What the sheet said of them then (`restBase`) */
  base?: Record<string, RestBase>;
}

/** The newest rest of the whole group this state holds (src/lib/rests/take.ts); `dice`: its Hit Point Dice still wait for the player */
export interface GroupRest {
  id: string;
  /** When it started, in milliseconds */
  at: number;
  dice?: true;
}

export interface CharacterPlayState {
  version: typeof PLAY_STATE_VERSION;
  /** Hit points lost; current hit points are `max - damage` */
  damage: number;
  tempHp: number;
  /**
   * The 100% of the temporary hit point ring: set to a new value whenever it
   * is higher than the current one, kept when a lower value is set or damage
   * is taken, reset at 0.
   */
  tempMax: number;
  deathSaves: { successes: number; failures: number };
  /** Expended spell slots per spell level, index 0 = level 1 */
  spentSlots: number[];
  spentPact: number;
  /** Spent hit dice per die size (`"8"`) */
  spentHitDice: Record<string, number>;
  /** Expended uses per class counter key (`rages`) */
  spentUses: Record<string, number>;
  /** Heroic Inspiration */
  inspiration: boolean;
  /**
   * Experience Points the player keeps for a character outside a campaign
   * (in a campaign only the DM's ledger counts); absent until set
   */
  xp?: number;
  /** Conditions the player set (SRD order, without Exhaustion); absent when none */
  conditions?: ToggleCondition[];
  /** Exhaustion level 1..6; absent at 0 */
  exhaustion?: number;
  /** Exhaustion levels among them that a pursuit cost (plan 20261221/05, phase 2, house rule): any rest takes them away */
  chased?: number;
  /** The player's own notes during play: no DM approval, only the owner reads them; absent when empty */
  notes?: string;
  /** A note for the character's next turn in a fight ("plan ahead"); shown when the turn starts, absent when empty */
  turnNote?: string;
  /** Play state per companion id (companions in the sheet and summons); absent when every one is untouched */
  companions?: Record<string, CompanionPlay>;
  /** Creatures the character's spells summoned (Find Familiar, Animate Dead); absent when none */
  summons?: Summon[];
  /**
   * Picks changed after Long Rests (prepared spells, Weapon Mastery, ...), by
   * slot id; they override the build's picks at the table. No DM approval:
   * the rules allow the change. Absent when none.
   */
  restChoices?: Record<string, string[]>;
  /**
   * What the sheet said of each of these slots when it was chosen: an edit of
   * the sheet since then came later and wins (`restPicks`). Absent for slots
   * chosen before it existed, until the owner opens the sheet.
   */
  restBase?: Record<string, RestBase>;
  /**
   * A rest whose choices are not answered yet. Kept only where the campaign
   * lets players change prepared spells after a rest alone
   * (src/lib/campaign/spellRule.ts), so the choices stay open on every device
   * until the player answers. Absent when nothing waits.
   */
  restWindow?: RestWindow;
  /** The rest of the group booked last, so each counts once. Absent until the first one. */
  groupRest?: GroupRest;
  /** Spells the player marked as favorites in the spellbook (refs); absent when none */
  favoriteSpells?: string[];
  /**
   * Magic items the character is attuned to (refs, at most `ATTUNEMENT_MAX`);
   * items that require Attunement work only while listed (plan
   * 20261217_plan_srd_magic_items.md, M2). Absent when none.
   */
  attuned?: string[];
  /**
   * The last event of a running encounter booked into this state (phase
   * P6b), so each change by a DM counts once. Absent outside encounters.
   */
  encounter?: EncounterMarker;
  /**
   * The last booked event of the other open fights (plan
   * 20261221_plan_next_stage/02, phase 4): a paused fight goes on where its
   * booking stopped, also after another fight. Absent when none.
   */
  fights?: BookedFight[];
  /**
   * Automatic wear of the item condition house rule (phase L2): uses counted
   * since the item line last lost a stage, by line key (`<ref>|<stage>`).
   * Absent when none.
   */
  wear?: Record<string, number>;
  /**
   * Repair attempts (phase L3) by `<method>:<line key>`, with the rest that
   * frees the item for the next attempt. Absent when none.
   */
  repairs?: Record<string, 'short' | 'long'>;
  /**
   * Worn and wielded items by slot (paper doll, src/lib/play/equipment.ts).
   * Present once the player has used a slot: Armor Class then counts only
   * the worn armor and Shield. Empty object when everything was taken off.
   */
  equipped?: Equipped;
  /** Packs (Backpack, Sack): contents, names and carrying companions; absent until something is packed */
  packs?: Packs;
  /** Food and water of the day (sustenance.ts); absent until the character eats or drinks */
  sustenance?: Sustenance;
  /** Pints of water left in liquid containers by item; absent items are full */
  liquids?: Record<string, number>;
  /** Hours of fuel in light sources that are not in a slot, by item (stowFuel); absent: empty */
  stowedFuel?: Record<string, number>;
  /**
   * Doses left in the opened item of a kind that holds several (Restorative
   * Ointment: 1d4 + 1), by item; absent: none opened (`useDose`)
   */
  doses?: Record<string, number>;
  /**
   * The sheet `damage` was counted on, so every device fits it to a lower
   * maximum the same way and only once (`normalizePlayState`). Stands where
   * the player's own counters stood until they were removed, because older
   * pages read that key and drop it; absent after they stored
   * (src/lib/versions/formats.ts).
   */
  trackers?: DamageOn;
}

/** Hit point maximum and revision of the owner's stored sheet */
export interface DamageOn {
  maxHp: number;
  sheet: number;
}

/** Line key of the wear counter and repair attempts: `<ref>|<stage>` */
export const wearKey = (ref: string, condition: string) => `${ref}|${condition}`;
const WEAR_KEY = /^[a-z0-9:@._-]{1,200}\|[a-z0-9][a-z0-9-]{0,39}$/i;
const REPAIR_KEY = /^(?:tool|spell):[a-z0-9:@._-]{1,200}\|[a-z0-9][a-z0-9-]{0,39}$/i;
export const WEAR_LIMITS = { lines: 200, uses: 10_000 } as const;

/** Longest play notes, as long as the notes of the sheet */
export const PLAY_NOTES_MAX = 20_000;
/** Longest note for the next turn */
export const TURN_NOTE_MAX = 500;

/**
 * The play state without the player's own XP: in a campaign only the DM's
 * ledger counts, and own XP lapse on joining (level-up plan, section 12.2).
 */
export function withoutOwnXp(state: CharacterPlayState): CharacterPlayState {
  if (state.xp === undefined) return state;
  const { xp: _dropped, ...rest } = state;
  return rest;
}

export function emptyPlayState(): CharacterPlayState {
  return {
    version: PLAY_STATE_VERSION,
    damage: 0,
    tempHp: 0,
    tempMax: 0,
    deathSaves: { successes: 0, failures: 0 },
    spentSlots: Array.from({ length: SPELL_LEVELS }, () => 0),
    spentPact: 0,
    spentHitDice: {},
    spentUses: {},
    inspiration: false,
  };
}

// ---------------------------------------------------------------------------
// Limits from the sheet
// ---------------------------------------------------------------------------

/** A class counter with uses (Rages, Channel Divinity, Focus Points, ...) */
export interface PlayResource {
  key: string;
  name: LocalizedText;
  max: number;
  recharge: CounterRecharge;
  /** Item charges: how many come back at the Long Rest ("1d6+1"; all without it) */
  regain?: string;
}

export interface PlayLimits {
  maxHp: number;
  /** Revision of the owner's stored sheet they come from; absent where no stored play state is fitted to it */
  sheet?: number;
  conModifier: number;
  /** Spell slots per spell level, index 0 = level 1 */
  slots: number[];
  pact: { count: number; level: number } | null;
  hitDice: { die: number; count: number }[];
  uses: PlayResource[];
  /** Casts without a spell slot (from the sheet); own resources are in `uses` too */
  freeCasts: FreeCast[];
  /** Temporary hit points homebrew traits give after a Long Rest (`long`) or any rest (`short`) */
  restTempHp?: { short: number; long: number };
  /** Temporary hit points homebrew traits give for one use (key of `uses`) */
  useTempHp?: { use: string; amount: number }[];
}

/**
 * `revision`: of the stored sheet of a player's character, wherever its play
 * state is read with these limits; without it, damage counted on a higher
 * maximum looks like dying. null: an NPC, or no play state at all.
 */
export function playLimits(sheet: CharacterSheet, content: RulesContent, revision: number | null): PlayLimits {
  const casting = sheet.spellcastingClasses;
  // Extra slots of homebrew grants are part of the casting classes' slots; without such a class they stand alone
  const slots = casting.find((info) => info.spellSlots.length > 0)?.spellSlots ?? sheet.traits?.spellSlots ?? [];
  const uses: PlayResource[] = [];
  for (const cls of sheet.classes) {
    for (const counter of content.get('class', cls.ref)?.data.counters ?? []) {
      const value = sheet.counters[counter.key];
      if (!counter.recharge || typeof value !== 'number' || value < 1 || uses.some((use) => use.key === counter.key)) continue;
      uses.push({ key: counter.key, name: counter.name, max: value, recharge: counter.recharge });
    }
  }
  // Casts without a spell slot that don't spend a class counter are own uses, named after the spell
  for (const cast of sheet.freeCasts ?? []) {
    if (cast.counter || uses.some((use) => use.key === cast.key)) continue;
    const spell = content.get('spell', cast.spell);
    if (spell) uses.push({ key: cast.key, name: spell.name, max: cast.max, recharge: cast.recharge ?? 'long' });
  }
  // Limited uses of homebrew feats, backgrounds and species
  for (const use of sheet.traits?.uses ?? []) if (!uses.some((entry) => entry.key === use.key)) uses.push(use);
  // Charges of carried magic items (Staff, Wand), regained on rests like counters
  uses.push(...itemChargeResources(sheet.carried ?? sheet.equipment.items, content).filter((resource) => !uses.some((use) => use.key === resource.key)));
  return {
    maxHp: sheet.hitPoints.max,
    ...(revision ? { sheet: revision } : {}),
    conModifier: sheet.abilities.con.modifier,
    slots: Array.from({ length: SPELL_LEVELS }, (_, index) => slots[index] ?? 0),
    pact: casting.find((info) => info.pactSlots)?.pactSlots ?? null,
    hitDice: sheet.hitPoints.dice,
    uses,
    freeCasts: sheet.freeCasts ?? [],
    ...(sheet.traits && sheet.traits.restTempHp.short + sheet.traits.restTempHp.long > 0 ? { restTempHp: sheet.traits.restTempHp } : {}),
    ...(sheet.traits && sheet.traits.useTempHp.length > 0 ? { useTempHp: sheet.traits.useTempHp } : {}),
  };
}

// ---------------------------------------------------------------------------
// Derived values
// ---------------------------------------------------------------------------

export const currentHp = (state: CharacterPlayState, limits: PlayLimits) => Math.max(0, limits.maxHp - state.damage);
export const isDying = (state: CharacterPlayState, limits: PlayLimits) => limits.maxHp > 0 && currentHp(state, limits) === 0;
export const isStable = (state: CharacterPlayState) => state.deathSaves.successes >= 3;
/** Three failed death saves, or Exhaustion level 6 */
export const isDead = (state: CharacterPlayState) => state.deathSaves.failures >= 3 || (state.exhaustion ?? 0) >= EXHAUSTION_MAX;
export const spentHitDice = (state: CharacterPlayState, die: number) => state.spentHitDice[String(die)] ?? 0;
export const spentUses = (state: CharacterPlayState, key: string) => state.spentUses[key] ?? 0;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.trunc(value)));

/** Another device of the owner took over a newer sheet and fitted the state to it; this page waits for that sheet */
const isAhead = (state: CharacterPlayState, { sheet }: PlayLimits): state is CharacterPlayState & { trackers: DamageOn } => sheet !== undefined && !!state.trackers && state.trackers.sheet > sheet;

/** The limits to show and count with: a state from a newer sheet brings its maximum along */
export const limitsOf = (state: CharacterPlayState, limits: PlayLimits): PlayLimits => (isAhead(state, limits) ? { ...limits, maxHp: state.trackers.maxHp } : limits);

/** A state as its page opens it, together with the sheet: a number from another sheet (a copy, a former version) can't be newer */
export const openedPlayState = (state: CharacterPlayState, limits: PlayLimits): CharacterPlayState =>
  normalizePlayState(isAhead(state, limits) ? { ...state, trackers: { ...state.trackers, sheet: 0 } } : state, limits);

/**
 * Clamps every spent amount to the limits of the current sheet. Damage counts
 * from the maximum, so a sheet that lowers it since the damage was counted
 * would take hit points that still fit: these are kept. Without `trackers`
 * nobody knows that maximum, and the damage stays as it is.
 */
export function normalizePlayState(state: CharacterPlayState, limits: PlayLimits): CharacterPlayState {
  if (isAhead(state, limits)) return { ...state, damage: Math.min(state.damage, state.trackers.maxHp) };
  const { maxHp, sheet } = limits;
  const on = state.trackers;
  const lost = sheet !== undefined && on && on.sheet < sheet ? Math.max(0, on.maxHp - maxHp) : 0;
  const spentHitDiceByDie: Record<string, number> = {};
  for (const group of limits.hitDice) {
    const spent = clamp(state.spentHitDice[String(group.die)] ?? 0, 0, group.count);
    if (spent > 0) spentHitDiceByDie[String(group.die)] = spent;
  }
  const uses: Record<string, number> = {};
  for (const use of limits.uses) {
    const spent = clamp(state.spentUses[use.key] ?? 0, 0, use.max);
    if (spent > 0) uses[use.key] = spent;
  }
  return {
    ...state,
    damage: clamp(state.damage - lost, 0, maxHp),
    ...(sheet !== undefined ? { trackers: { maxHp, sheet } } : {}),
    spentSlots: limits.slots.map((count, index) => clamp(state.spentSlots[index] ?? 0, 0, count)),
    spentPact: clamp(state.spentPact, 0, limits.pact?.count ?? 0),
    spentHitDice: spentHitDiceByDie,
    spentUses: uses,
  };
}

// ---------------------------------------------------------------------------
// Hit points and death saves
// ---------------------------------------------------------------------------

const resetDeathSaves = (state: CharacterPlayState): CharacterPlayState => ({ ...state, deathSaves: { successes: 0, failures: 0 } });

/**
 * Damage goes to temporary hit points first. Damage at 0 hit points is a
 * failed death save (two on a critical hit); damage that leaves at least
 * the hit point maximum after reaching 0 kills outright.
 */
export function applyDamage(state: CharacterPlayState, limits: PlayLimits, amount: number, critical = false): CharacterPlayState {
  const value = clamp(amount, 0, PLAY_LIMITS.hitPoints);
  if (value === 0) return state;
  const absorbed = Math.min(state.tempHp, value);
  const rest = value - absorbed;
  const tempHp = state.tempHp - absorbed;
  const next = { ...state, tempHp, tempMax: tempHp === 0 ? 0 : state.tempMax };
  if (rest === 0) return next;
  if (isDying(state, limits)) {
    const failures = rest >= limits.maxHp ? 3 : Math.min(3, state.deathSaves.failures + (critical ? 2 : 1));
    return { ...next, deathSaves: { ...state.deathSaves, failures, successes: isStable(state) ? 0 : state.deathSaves.successes } };
  }
  const hp = currentHp(state, limits);
  const overflow = rest - hp;
  const damage = Math.min(limits.maxHp, state.damage + rest);
  if (overflow >= limits.maxHp) return { ...next, damage, deathSaves: { successes: 0, failures: 3 } };
  return { ...next, damage };
}

/** Healing above 0 hit points ends dying and resets death saves */
export function heal(state: CharacterPlayState, limits: PlayLimits, amount: number): CharacterPlayState {
  const value = clamp(amount, 0, PLAY_LIMITS.hitPoints);
  if (value === 0 || isDead(state)) return state;
  const next = { ...state, damage: Math.max(0, state.damage - value) };
  return isDying(state, limits) ? resetDeathSaves(next) : next;
}

/**
 * Corrects a death that should not have happened (plan
 * 20261215_plan_session_one_feedback.md, S0, B1): by the rules a dead
 * character regains no hit points, so healing leaves it dead; this DM
 * correction clears the death saves and sets the hit points (at least 1).
 * Exhaustion 6 is lowered to 5 only on request (`lowerExhaustion`).
 */
export function correctDeath(state: CharacterPlayState, limits: PlayLimits, hp: number, lowerExhaustion = false): CharacterPlayState {
  const value = clamp(Math.round(hp), 1, limits.maxHp);
  const next = { ...state, damage: limits.maxHp - value, deathSaves: { successes: 0, failures: 0 } };
  return lowerExhaustion && (state.exhaustion ?? 0) >= EXHAUSTION_MAX ? setExhaustion(next, EXHAUSTION_MAX - 1) : next;
}

/**
 * Hit points a DM role sets in a fight (S4): absolute values that win over
 * the owner's. Above 0 hit points the death saves reset unless given, so a
 * character dead of three failures lives again; Exhaustion 6 is lowered to 5
 * only on request (`lower`). Temporary hit points change only when given.
 */
export function setHitPointsByDm(
  state: CharacterPlayState,
  limits: PlayLimits,
  set: { hp: number; temp?: number; deathSaves?: { successes: number; failures: number }; lower?: boolean },
): CharacterPlayState {
  const hp = clamp(set.hp, 0, limits.maxHp);
  let next: CharacterPlayState = { ...state, damage: limits.maxHp - hp };
  if (set.temp !== undefined) next = setTempHp(next, set.temp);
  if (set.deathSaves) next = setDeathSaves(next, set.deathSaves.successes, set.deathSaves.failures);
  else if (hp > 0) next = resetDeathSaves(next);
  return set.lower && (state.exhaustion ?? 0) >= EXHAUSTION_MAX ? setExhaustion(next, EXHAUSTION_MAX - 1) : next;
}

/** Death by Exhaustion 6 (the death saves alone don't explain it) */
export const deadOfExhaustion = (state: CharacterPlayState) => (state.exhaustion ?? 0) >= EXHAUSTION_MAX;

/**
 * Sets the current hit points directly (editing the pill). Above 0 a dying
 * character is no longer dying, so the death saves reset; at 0 it is dying.
 */
export function setCurrentHp(state: CharacterPlayState, limits: PlayLimits, value: number): CharacterPlayState {
  if (isDead(state)) return state;
  const hp = clamp(value, 0, limits.maxHp);
  const next = { ...state, damage: limits.maxHp - hp };
  return hp > 0 && isDying(state, limits) ? resetDeathSaves(next) : next;
}

/**
 * Temporary hit points don't stack: the new value replaces the old one. A
 * value higher than the current one becomes the new 100% of the ring; a lower
 * one keeps the old maximum. `base` is the state when editing started, so
 * the steps of typing a number (1, then 12) compare with the value before.
 */
export function setTempHp(state: CharacterPlayState, amount: number, base: Pick<CharacterPlayState, 'tempHp' | 'tempMax'> = state): CharacterPlayState {
  const tempHp = clamp(amount, 0, PLAY_LIMITS.hitPoints);
  const tempMax = tempHp === 0 ? 0 : tempHp > base.tempHp ? tempHp : Math.max(base.tempMax, tempHp);
  return { ...state, tempHp, tempMax };
}

export function setDeathSaves(state: CharacterPlayState, successes: number, failures: number): CharacterPlayState {
  return { ...state, deathSaves: { successes: clamp(successes, 0, 3), failures: clamp(failures, 0, 3) } };
}

/**
 * A death saving throw with the natural d20: 20 regains 1 hit point, 1
 * counts as two failures, 10 or higher is a success.
 */
export function applyDeathSave(state: CharacterPlayState, limits: PlayLimits, natural: number): CharacterPlayState {
  if (!isDying(state, limits) || isDead(state) || isStable(state)) return state;
  if (natural === 20) return resetDeathSaves({ ...state, damage: Math.max(0, limits.maxHp - 1) });
  const { successes, failures } = state.deathSaves;
  if (natural === 1) return setDeathSaves(state, successes, failures + 2);
  return natural >= 10 ? setDeathSaves(state, successes + 1, failures) : setDeathSaves(state, successes, failures + 1);
}

// ---------------------------------------------------------------------------
// Spell slots and uses
// ---------------------------------------------------------------------------

/** Sets the expended slots of a spell level (0..count) */
export function setSpentSlots(state: CharacterPlayState, limits: PlayLimits, level: number, spent: number): CharacterPlayState {
  if (level < 1 || level > SPELL_LEVELS) return state;
  const spentSlots = [...state.spentSlots];
  spentSlots[level - 1] = clamp(spent, 0, limits.slots[level - 1] ?? 0);
  return { ...state, spentSlots };
}

export function setSpentPact(state: CharacterPlayState, limits: PlayLimits, spent: number): CharacterPlayState {
  return { ...state, spentPact: clamp(spent, 0, limits.pact?.count ?? 0) };
}

export function setSpentUses(state: CharacterPlayState, limits: PlayLimits, key: string, spent: number): CharacterPlayState {
  const use = limits.uses.find((candidate) => candidate.key === key);
  if (!use) return state;
  return { ...state, spentUses: { ...state.spentUses, [key]: clamp(spent, 0, use.max) } };
}

/** The play state with the cost given back (never below nothing spent) */
export function refundPaid(state: CharacterPlayState, limits: PlayLimits, paid: ActionPaid): CharacterPlayState {
  if (paid.kind === 'slot') return setSpentSlots(state, limits, paid.level, (state.spentSlots[paid.level - 1] ?? 0) - 1);
  if (paid.kind === 'pact') return setSpentPact(state, limits, state.spentPact - 1);
  return setSpentUses(state, limits, paid.key, (state.spentUses[paid.key] ?? 0) - paid.count);
}

/** Spends uses of whatever state holds once an action in a fight is stored */
export const spendUses =
  (limits: PlayLimits, key: string, count: number) =>
  (state: CharacterPlayState): CharacterPlayState =>
    setSpentUses(state, limits, key, spentUses(state, key) + count);

// ---------------------------------------------------------------------------
// Rests (SRD 5.2.1, "Short Rest" and "Long Rest")
// ---------------------------------------------------------------------------

/**
 * Spends hit dice of one size during a short rest, one roll per die: each
 * die regains its roll plus the Constitution modifier (at least 1). Spent
 * hit dice come back only with a long rest. Returns null when fewer dice of
 * that size are left than rolled.
 */
export function spendHitDice(
  state: CharacterPlayState,
  limits: PlayLimits,
  die: number,
  rolls: readonly number[],
): { state: CharacterPlayState; healed: number } | null {
  const group = limits.hitDice.find((candidate) => candidate.die === die);
  const spent = spentHitDice(state, die);
  if (!group || rolls.length === 0 || spent + rolls.length > group.count || isDead(state)) return null;
  const healed = rolls.reduce((sum, rolled) => sum + Math.max(1, rolled + limits.conModifier), 0);
  const spentHitDiceByDie = { ...state.spentHitDice, [String(die)]: spent + rolls.length };
  return { state: heal({ ...state, spentHitDice: spentHitDiceByDie }, limits, healed), healed };
}

/**
 * Spends one use of a homebrew trait for its temporary hit points. Null when
 * no use is left, the character already has as many temporary hit points or
 * more (they don't stack), the trait gives none for this use or the
 * character is dead.
 */
export function spendUseForTempHp(state: CharacterPlayState, limits: PlayLimits, key: string): CharacterPlayState | null {
  const use = limits.uses.find((entry) => entry.key === key);
  const gain = limits.useTempHp?.find((entry) => entry.use === key)?.amount ?? 0;
  if (!use || gain <= state.tempHp || spentUses(state, key) >= use.max || isDead(state)) return null;
  return setTempHp(setSpentUses(state, limits, key, spentUses(state, key) + 1), gain);
}

/** Short rest: Pact Magic slots, `short` uses all, `short-one` uses one back */
export function shortRest(state: CharacterPlayState, limits: PlayLimits): CharacterPlayState {
  const uses: Record<string, number> = {};
  for (const use of limits.uses) {
    const spent = spentUses(state, use.key);
    const left = use.recharge === 'short' ? 0 : use.recharge === 'short-one' ? Math.max(0, spent - 1) : spent;
    if (left > 0) uses[use.key] = left;
  }
  const rested = repairsAfter({ ...withoutChased(state), ...withoutRestDice(state), spentPact: 0, spentUses: uses }, 'short');
  // Temporary hit points don't stack: the trait's amount counts when it is higher
  const gain = limits.restTempHp?.short ?? 0;
  return gain > rested.tempHp && !isDead(state) ? setTempHp(rested, gain) : rested;
}

/**
 * Long rest: all hit points, all spent hit dice, all slots and uses.
 * Temporary hit points end, unless a homebrew trait gives some after the
 * rest. A dead character doesn't rest. Item charges with a `regain` come
 * back by the amount rolled for them (`regained`, rolled by the caller);
 * without a roll they all come back.
 */
export function longRest(state: CharacterPlayState, limits: PlayLimits, regained: Readonly<Record<string, number>> = {}): CharacterPlayState {
  if (isDead(state)) return state;
  const gain = Math.max(limits.restTempHp?.long ?? 0, limits.restTempHp?.short ?? 0);
  const rested = compact({
    ...repairsAfter(state, 'long'),
    ...withoutRestDice(state),
    damage: 0,
    tempHp: 0,
    tempMax: 0,
    deathSaves: { successes: 0, failures: 0 },
    spentSlots: limits.slots.map(() => 0),
    spentPact: 0,
    spentHitDice: {},
    spentUses: Object.fromEntries(
      limits.uses.flatMap((use) => {
        const rolled = use.regain ? regained[use.key] : undefined;
        const left = rolled === undefined ? 0 : Math.max(0, spentUses(state, use.key) - rolled);
        return left > 0 ? [[use.key, left]] : [];
      }),
    ),
    // A Long Rest removes one Exhaustion level, and all that a pursuit cost
    ...exhaustionField(lastingExhaustion(state) - 1),
    chased: undefined,
    companions: companionsField(Object.fromEntries(Object.entries(state.companions ?? {}).map(([id, play]) => [id, restCompanion(play)]))),
  });
  return gain > 0 ? setTempHp(rested, gain) : rested;
}

/** What a Long Rest that ends the day brought (plan 20261220, 4.3) */
export interface RestDay {
  state: CharacterPlayState;
  /** Null when the character doesn't keep track of food and water */
  day: (DayEnd & { gained: number; hungry: boolean }) | null;
}

/**
 * Long Rest that also ends the day (SRD "Malnutrition", "Dehydration"): a
 * character who keeps track of food and water (`sustenance` set, from the
 * first meal or drink on) gets the day's consequences, and the meters start
 * over. `foodSave` is the total of the Constitution save the day called for;
 * without it (the roll was asked of the player) the save counts as passed.
 * Exhaustion the day brings can't be removed by this rest (SRD: not until
 * the creature eats or drinks enough), so the rest's level is kept then.
 * `needs` null: the campaign keeps no track of provisions (supplyRules.ts).
 * The meters are cleared then, so no old day counts once it does again.
 * The campaign calendar is never touched.
 */
export function longRestEndingDay(state: CharacterPlayState, limits: PlayLimits, needs: { food: number; water: number } | null, regained: Readonly<Record<string, number>> = {}, foodSave?: number): RestDay {
  const rested = longRest(state, limits, regained);
  if (isDead(state) || !state.sustenance) return { state: rested, day: null };
  if (!needs) {
    const { sustenance: _uncounted, ...kept } = rested;
    return { state: kept, day: null };
  }
  const day = endDay(state.sustenance, needs);
  const hungry = day.foodSave && foodSave !== undefined && foodSaveExhaustion(foodSave) > 0;
  const gained = day.exhaustion + (hungry ? 1 : 0);
  const next = { ...rested, sustenance: day.next };
  return { state: gained > 0 ? setExhaustion(next, lastingExhaustion(state) + gained) : next, day: { ...day, gained, hungry } };
}

// ---------------------------------------------------------------------------
// Conditions, Exhaustion and notes
// ---------------------------------------------------------------------------

const exhaustionField = (level: number) => (level > 0 ? { exhaustion: Math.min(level, EXHAUSTION_MAX) } : { exhaustion: undefined });

/** Drops optional fields that are undefined, so the stored JSON stays minimal */
function compact(state: CharacterPlayState): CharacterPlayState {
  const result = { ...state };
  for (const key of ['conditions', 'exhaustion', 'chased', 'notes', 'turnNote', 'xp', 'companions', 'summons', 'restChoices', 'restBase', 'restWindow', 'favoriteSpells', 'attuned', 'doses'] as const) if (result[key] === undefined) delete result[key];
  return result;
}

/** Companion entries worth storing; undefined when none is left */
function companionsField(companions: Record<string, CompanionPlay>): Record<string, CompanionPlay> | undefined {
  const kept = Object.entries(companions).filter(([, play]) => !isUntouched(play));
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

export const companionPlay = (state: CharacterPlayState, id: string): CompanionPlay => state.companions?.[id] ?? emptyCompanionPlay();

/** The state with one companion's play state replaced (an untouched one is dropped) */
export function setCompanionPlay(state: CharacterPlayState, id: string, play: CompanionPlay): CharacterPlayState {
  if (!isCompanionId(id)) return state;
  return compact({ ...state, companions: companionsField({ ...state.companions, [id]: play }) });
}

/**
 * The state without the play state of companions that are no longer on the
 * sheet (`ids`) and are no summons either
 */
export function keepCompanions(state: CharacterPlayState, ids: readonly string[]): CharacterPlayState {
  const kept = new Set([...ids, ...(state.summons ?? []).map((summon) => summon.id)]);
  if (!state.companions || Object.keys(state.companions).every((id) => kept.has(id))) return state;
  return compact({ ...state, companions: companionsField(Object.fromEntries(Object.entries(state.companions).filter(([id]) => kept.has(id)))) });
}

// ---------------------------------------------------------------------------
// Summoned creatures (src/lib/play/summons.ts)
// ---------------------------------------------------------------------------

const summonsField = (summons: readonly Summon[]): Summon[] | undefined => (summons.length > 0 ? [...summons] : undefined);

/**
 * The state with a creature summoned by a spell. A spell that allows one
 * creature replaces the earlier one: it comes back at full hit points and
 * without conditions, its notes stay.
 */
export function summonCreature(state: CharacterPlayState, spell: SummonSpell, creature: string, name: string, id?: string): CharacterPlayState {
  const before = state.summons ?? [];
  const summons = addSummon(before, spell, creature, name, id);
  if (summons.length === before.length && summons.every((summon, index) => summon === before[index])) return state;
  const replaced = summons.find((summon) => before.some((earlier) => earlier.id === summon.id && earlier !== summon));
  let next = compact({ ...state, summons: summonsField(summons) });
  if (replaced && state.companions?.[replaced.id]) {
    const notes = state.companions[replaced.id].notes;
    next = setCompanionPlay(next, replaced.id, { ...emptyCompanionPlay(), ...(notes ? { notes } : {}) });
  }
  return next;
}

export function renameSummoned(state: CharacterPlayState, id: string, name: string): CharacterPlayState {
  return compact({ ...state, summons: summonsField(renameSummon(state.summons ?? [], id, name)) });
}

/** The state without the creature and its play state */
export function dismissSummon(state: CharacterPlayState, id: string): CharacterPlayState {
  const summons = (state.summons ?? []).filter((summon) => summon.id !== id);
  const companions = state.companions ? companionsField(Object.fromEntries(Object.entries(state.companions).filter(([key]) => key !== id))) : undefined;
  return compact({ ...state, summons: summonsField(summons), companions });
}

// Choices changed after a Long Rest (src/lib/rules/srd521/restChoices.ts)

/**
 * The state with the picks of one slot changed after a Long Rest; `picks`
 * null drops the override, so the build's picks count again. `base` is what
 * the sheet says of the slot now. The rules engine checks the picks against
 * the slot when it applies them.
 */
export function setRestChoice(state: CharacterPlayState, slotId: string, picks: readonly string[] | null, base: RestBase): CharacterPlayState {
  const next = { ...(state.restChoices ?? {}) };
  if (picks && picks.length > 0) next[slotId] = [...new Set(picks)];
  else delete next[slotId];
  const parsed = Object.keys(next).length > 0 ? parseRestChoices(next) : null;
  if (Object.keys(next).length > 0 && !parsed) return state;
  const bases = { ...(state.restBase ?? {}) };
  if (parsed?.[slotId]) bases[slotId] = base;
  else delete bases[slotId];
  return compact({ ...state, restChoices: parsed ?? undefined, restBase: Object.keys(bases).length > 0 ? bases : undefined });
}

/**
 * The state with the choices of a finished rest open. A Short Rest leaves
 * the choices of a Long Rest open that nobody has answered: they allow more.
 */
export function openRestWindow(state: CharacterPlayState, rest: RestWindow['rest']): CharacterPlayState {
  if (rest === 'short' && state.restWindow?.rest === 'long') return state;
  return { ...state, restWindow: restWindowOf(state, rest) };
}

/** A rest with the picks it began with */
export const restWindowOf = ({ restChoices, restBase }: CharacterPlayState, rest: RestWindow['rest']): RestWindow => ({ rest, ...(restChoices ? { before: restChoices, ...(restBase ? { base: restBase } : {}) } : {}) });

/** The state once the player has answered the choices after a rest */
export const closeRestWindow = (state: CharacterPlayState): CharacterPlayState => compact({ ...state, restWindow: undefined });

function parseRestWindow(value: unknown): RestWindow | null {
  if (!isObject(value) || !hasOnly(value, ['rest', 'before', 'base']) || (value.rest !== 'short' && value.rest !== 'long')) return null;
  if (value.before === undefined) return value.base === undefined ? { rest: value.rest } : null;
  const before = parseRestChoices(value.before);
  const base = value.base === undefined ? undefined : parseRestBase(value.base);
  return before && base !== null ? { rest: value.rest, before, ...(base ? { base } : {}) } : null;
}

function parseGroupRest(value: unknown): GroupRest | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'at', 'dice']) || !isUuid(value.id) || !isCount(value.at, Number.MAX_SAFE_INTEGER)) return null;
  if (value.dice !== undefined && value.dice !== true) return null;
  return { id: value.id, at: value.at, ...(value.dice ? { dice: true } : {}) };
}

/** Another rest: the Hit Point Dice of the last one no longer wait */
const withoutRestDice = ({ groupRest }: CharacterPlayState): Pick<CharacterPlayState, 'groupRest'> => (groupRest ? { groupRest: { id: groupRest.id, at: groupRest.at } } : {});

// Favorite spells (spellbook tab): the player's own marks, no DM approval

const FAVORITE_REF = /^[a-z]+:[a-z0-9:@._-]{1,200}$/i;
const FAVORITES_MAX = 300;

/** The state with a spell marked as favorite or not */
export function setFavoriteSpell(state: CharacterPlayState, ref: string, favorite: boolean): CharacterPlayState {
  if (!FAVORITE_REF.test(ref)) return state;
  const current = state.favoriteSpells ?? [];
  const next = favorite ? (current.includes(ref) ? current : [...current, ref].slice(-FAVORITES_MAX)) : current.filter((value) => value !== ref);
  return compact({ ...state, favoriteSpells: next.length > 0 ? next : undefined });
}

// Attunement (SRD 5.2.1 "Attunement"): at most three magic items at a time

export const ATTUNEMENT_MAX = 3;

/** The state attuned to an item or not; a fourth item is refused (the state stays) */
export function setAttuned(state: CharacterPlayState, ref: string, attuned: boolean): CharacterPlayState {
  if (!FAVORITE_REF.test(ref)) return state;
  const current = state.attuned ?? [];
  if (attuned && (current.includes(ref) || current.length >= ATTUNEMENT_MAX)) return state;
  const next = attuned ? [...current, ref] : current.filter((value) => value !== ref);
  return compact({ ...state, attuned: next.length > 0 ? next : undefined });
}

/** The state with the choices of one rest taken back: `before` holds each slot this rest may change with its override from before (null for none) and what the sheet says of it, all others stay */
export const resetRestChoices = (state: CharacterPlayState, before: Iterable<readonly [string, readonly string[] | null, RestBase]>): CharacterPlayState =>
  [...before].reduce((next, [slotId, picks, base]) => setRestChoice(next, slotId, picks, base), state);

export function setCondition(state: CharacterPlayState, condition: ToggleCondition, on: boolean): CharacterPlayState {
  const current = new Set(state.conditions ?? []);
  if (on) current.add(condition);
  else current.delete(condition);
  const conditions = TOGGLE_CONDITIONS.filter((candidate) => current.has(candidate));
  return compact({ ...state, conditions: conditions.length > 0 ? conditions : undefined });
}

export function setExhaustion(state: CharacterPlayState, level: number): CharacterPlayState {
  const next = clamp(Math.round(level), 0, EXHAUSTION_MAX);
  return compact({ ...state, ...exhaustionField(next), chased: Math.min(state.chased ?? 0, next) || undefined });
}

/** One Exhaustion level from a pursuit, counted apart because any rest takes it away */
export function addChased(state: CharacterPlayState): CharacterPlayState {
  const next = setExhaustion(state, (state.exhaustion ?? 0) + 1);
  return { ...next, chased: Math.min((state.chased ?? 0) + 1, next.exhaustion ?? 0) };
}

/** Exhaustion that a Short Rest leaves */
export const lastingExhaustion = (state: CharacterPlayState): number => (state.exhaustion ?? 0) - (state.chased ?? 0);

/** The dead don't rest */
const withoutChased = (state: CharacterPlayState): CharacterPlayState => (state.chased && !isDead(state) ? compact({ ...state, ...exhaustionField(lastingExhaustion(state)), chased: undefined }) : state);

export function setPlayNotes(state: CharacterPlayState, notes: string): CharacterPlayState {
  const value = notes.slice(0, PLAY_NOTES_MAX);
  return compact({ ...state, notes: value.trim() ? value : undefined });
}

/** Sets or clears the note for the next turn (plan homebrew mechanics, H) */
export function setTurnNote(state: CharacterPlayState, note: string): CharacterPlayState {
  const value = clip(note, TURN_NOTE_MAX);
  return compact({ ...state, turnNote: value ? value : undefined });
}

// ---------------------------------------------------------------------------
// Parser for the decrypted section
// ---------------------------------------------------------------------------

const isCount = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;
// Class counters and own resources (`favored-enemy`), and item charges (`item:<item reference>`)
const COUNT_KEY = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*|(?:item|grant):[a-z0-9:@._-]{1,200})$/i;
/**
 * `tempMax` came later; states stored before it are still read. `trackers`
 * once held a list of the player's own counters; any such list is dropped.
 */
const OPTIONAL_STATE_KEYS = ['tempMax', 'trackers', 'xp', 'conditions', 'exhaustion', 'chased', 'notes', 'turnNote', 'companions', 'summons', 'restChoices', 'restBase', 'restWindow', 'groupRest', 'favoriteSpells', 'attuned', 'encounter', 'fights', 'wear', 'repairs', 'equipped', 'packs', 'sustenance', 'liquids', 'stowedFuel', 'doses'];
/** Highest Experience Point total a play state keeps */
export const PLAY_XP_MAX = 1_000_000;
const STATE_KEYS = ['version', 'damage', 'tempHp', 'deathSaves', 'spentSlots', 'spentPact', 'spentHitDice', 'spentUses', 'inspiration'];

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function parseCounts(value: unknown, key: RegExp): Record<string, number> | null {
  if (!isObject(value) || Object.keys(value).length > 40) return null;
  const result: Record<string, number> = {};
  for (const [name, count] of Object.entries(value)) {
    if (!key.test(name) || !isCount(count, 100)) return null;
    result[name] = count;
  }
  return result;
}

/** Strict parser of the decrypted `state` section */
export function parsePlayState(value: unknown): CharacterPlayState | null {
  if (!isObject(value) || value.version !== PLAY_STATE_VERSION) return null;
  const keys = Object.keys(value);
  if (!STATE_KEYS.every((key) => Object.hasOwn(value, key)) || !keys.every((key) => STATE_KEYS.includes(key) || OPTIONAL_STATE_KEYS.includes(key))) return null;
  const { damage, tempHp, deathSaves, spentSlots, spentPact, inspiration } = value;
  if (!isCount(damage, PLAY_LIMITS.hitPoints) || !isCount(tempHp, PLAY_LIMITS.hitPoints) || typeof inspiration !== 'boolean') return null;
  const tempMax = value.tempMax ?? tempHp;
  if (!isCount(tempMax, PLAY_LIMITS.hitPoints) || tempMax < tempHp) return null;
  if (!isObject(deathSaves) || !hasExactKeys(deathSaves, ['successes', 'failures'])) return null;
  if (!isCount(deathSaves.successes, 3) || !isCount(deathSaves.failures, 3)) return null;
  if (!Array.isArray(spentSlots) || spentSlots.length !== SPELL_LEVELS || !spentSlots.every((count) => isCount(count, 10))) return null;
  if (!isCount(spentPact, 10)) return null;
  const hitDice = parseCounts(value.spentHitDice, /^(?:4|6|8|10|12|20)$/);
  const uses = parseCounts(value.spentUses, COUNT_KEY);
  if (!hitDice || !uses) return null;
  const xp = value.xp;
  if (xp !== undefined && !isCount(xp, PLAY_XP_MAX)) return null;
  const { conditions, exhaustion, chased, notes } = value;
  if (
    conditions !== undefined &&
    (!Array.isArray(conditions) ||
      conditions.length === 0 ||
      !conditions.every((condition) => (TOGGLE_CONDITIONS as readonly unknown[]).includes(condition)) ||
      new Set(conditions).size !== conditions.length)
  ) {
    return null;
  }
  if (exhaustion !== undefined && (!isCount(exhaustion, EXHAUSTION_MAX) || exhaustion === 0)) return null;
  if (chased !== undefined && (!isCount(chased, EXHAUSTION_MAX) || chased === 0 || !isCount(exhaustion, EXHAUSTION_MAX) || chased > exhaustion)) return null;
  if (notes !== undefined && (typeof notes !== 'string' || notes.length > PLAY_NOTES_MAX)) return null;
  const turnNote = value.turnNote;
  if (turnNote !== undefined && (typeof turnNote !== 'string' || turnNote.trim() === '' || turnNote.length > TURN_NOTE_MAX)) return null;
  let companions: Record<string, CompanionPlay> | undefined;
  if (value.companions !== undefined) {
    const entries = isObject(value.companions) ? Object.entries(value.companions) : null;
    if (!entries || entries.length === 0 || entries.length > COMPANION_LIMITS.count + SUMMON_LIMITS.count) return null;
    companions = {};
    for (const [id, entry] of entries) {
      const play = isCompanionId(id) ? parseCompanionPlay(entry) : null;
      if (!play) return null;
      companions[id] = play;
    }
  }
  let summons: Summon[] | undefined;
  if (value.summons !== undefined) {
    const parsed = parseSummons(value.summons);
    if (!parsed) return null;
    summons = parsed;
  }
  let restChoices: Record<string, string[]> | undefined;
  if (value.restChoices !== undefined) {
    const parsed = parseRestChoices(value.restChoices);
    if (!parsed) return null;
    restChoices = parsed;
  }
  let restBase: Record<string, RestBase> | undefined;
  if (value.restBase !== undefined) {
    const parsed = parseRestBase(value.restBase);
    if (!parsed) return null;
    // Two changes put together may leave one behind whose choice is gone: it says nothing any more
    const used = Object.entries(parsed).filter(([slot]) => restChoices?.[slot]);
    if (used.length > 0) restBase = Object.fromEntries(used);
  }
  const restWindow = value.restWindow === undefined ? undefined : parseRestWindow(value.restWindow);
  if (restWindow === null) return null;
  const groupRest = value.groupRest === undefined ? undefined : parseGroupRest(value.groupRest);
  if (groupRest === null) return null;
  let favoriteSpells: string[] | undefined;
  if (value.favoriteSpells !== undefined) {
    const list = value.favoriteSpells;
    if (!Array.isArray(list) || list.length === 0 || list.length > FAVORITES_MAX) return null;
    if (!list.every((ref) => typeof ref === 'string' && FAVORITE_REF.test(ref)) || new Set(list).size !== list.length) return null;
    favoriteSpells = list as string[];
  }
  const encounter = value.encounter === undefined ? undefined : parseEncounterMarker(value.encounter);
  if (encounter === null) return null;
  const fights = value.fights === undefined ? undefined : parseBookedFights(value.fights);
  if (fights === null) return null;
  const sustenance = value.sustenance === undefined ? undefined : parseSustenance(value.sustenance);
  if (sustenance === null) return null;
  const carried = parseCarriedPlay(value);
  if (!carried) return null;
  const on = value.trackers;
  return {
    version: PLAY_STATE_VERSION,
    damage,
    tempHp,
    tempMax,
    deathSaves: { successes: deathSaves.successes, failures: deathSaves.failures },
    spentSlots: spentSlots as number[],
    spentPact,
    spentHitDice: hitDice,
    spentUses: uses,
    inspiration,
    ...(xp !== undefined ? { xp: xp as number } : {}),
    ...(conditions !== undefined ? { conditions: TOGGLE_CONDITIONS.filter((condition) => (conditions as unknown[]).includes(condition)) } : {}),
    ...(exhaustion !== undefined ? { exhaustion: exhaustion as number } : {}),
    ...(chased !== undefined ? { chased } : {}),
    ...(notes !== undefined ? { notes: notes as string } : {}),
    ...(typeof turnNote === 'string' ? { turnNote } : {}),
    ...(companions ? { companions } : {}),
    ...(summons ? { summons } : {}),
    ...(restChoices ? { restChoices } : {}),
    ...(restBase ? { restBase } : {}),
    ...(restWindow ? { restWindow } : {}),
    ...(groupRest ? { groupRest } : {}),
    ...(favoriteSpells ? { favoriteSpells } : {}),
    ...(encounter ? { encounter } : {}),
    ...(fights ? { fights } : {}),
    ...(sustenance ? { sustenance } : {}),
    ...carried,
    ...(isObject(on) && hasExactKeys(on, ['maxHp', 'sheet']) && isCount(on.maxHp, PLAY_LIMITS.hitPoints) && isCount(on.sheet, Number.MAX_SAFE_INTEGER) ? { trackers: { maxHp: on.maxHp, sheet: on.sheet } } : {}),
  };
}

/** What a play state says about the things one carries: worn and attuned items, containers, and what is left in them */
export type CarriedPlay = Pick<CharacterPlayState, 'attuned' | 'wear' | 'repairs' | 'equipped' | 'packs' | 'liquids' | 'stowedFuel' | 'doses'>;

/** Strict parser of the carried part, shared by characters and NPCs with a stat block (statBlock.ts); looks at its own keys only */
export function parseCarriedPlay(value: Record<string, unknown>): CarriedPlay | null {
  let attuned: string[] | undefined;
  if (value.attuned !== undefined) {
    const list = value.attuned;
    if (!Array.isArray(list) || list.length === 0 || list.length > ATTUNEMENT_MAX) return null;
    if (!list.every((ref) => typeof ref === 'string' && FAVORITE_REF.test(ref)) || new Set(list).size !== list.length) return null;
    attuned = list as string[];
  }
  let wear: Record<string, number> | undefined;
  if (value.wear !== undefined) {
    const entries = isObject(value.wear) ? Object.entries(value.wear) : null;
    if (!entries || entries.length === 0 || entries.length > WEAR_LIMITS.lines) return null;
    if (!entries.every(([key, count]) => WEAR_KEY.test(key) && isCount(count, WEAR_LIMITS.uses) && (count as number) > 0)) return null;
    wear = Object.fromEntries(entries) as Record<string, number>;
  }
  let repairs: Record<string, 'short' | 'long'> | undefined;
  if (value.repairs !== undefined) {
    const entries = isObject(value.repairs) ? Object.entries(value.repairs) : null;
    if (!entries || entries.length === 0 || entries.length > WEAR_LIMITS.lines) return null;
    if (!entries.every(([key, rest]) => REPAIR_KEY.test(key) && (rest === 'short' || rest === 'long'))) return null;
    repairs = Object.fromEntries(entries) as Record<string, 'short' | 'long'>;
  }
  const equipped = value.equipped === undefined ? undefined : parseEquipped(value.equipped);
  if (equipped === null) return null;
  const packs = value.packs === undefined ? undefined : parsePacks(value.packs);
  if (packs === null) return null;
  const liquids = value.liquids === undefined ? undefined : parseLiquids(value.liquids);
  if (liquids === null) return null;
  const stowedFuel = value.stowedFuel === undefined ? undefined : parseLiquids(value.stowedFuel);
  if (stowedFuel === null || (stowedFuel && Object.values(stowedFuel).some((hours) => hours > 24))) return null;
  const doses = value.doses === undefined ? undefined : parseDoses(value.doses);
  if (doses === null) return null;
  return {
    ...(attuned ? { attuned } : {}),
    ...(wear ? { wear } : {}),
    ...(repairs ? { repairs } : {}),
    ...(equipped ? { equipped } : {}),
    ...(packs ? { packs } : {}),
    ...(liquids ? { liquids } : {}),
    ...(stowedFuel ? { stowedFuel } : {}),
    ...(doses ? { doses } : {}),
  };
}

/** Doses by item ref: 1 to `DOSES_MAX` each, at most 50 items */
function parseDoses(value: unknown): Record<string, number> | null {
  if (!isObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > 50) return null;
  const doses: Record<string, number> = {};
  for (const [ref, left] of entries) {
    if (!FAVORITE_REF.test(ref) || typeof left !== 'number' || !Number.isInteger(left) || left < 1 || left > DOSES_MAX) return null;
    doses[ref] = left;
  }
  return doses;
}

/** Sets food and water of the day */
export const setSustenance = (state: CharacterPlayState, sustenance: Sustenance): CharacterPlayState => ({ ...state, sustenance });

/** Sets the pints left in liquid containers */
export const setLiquids = (state: CharacterPlayState, liquids: Record<string, number>): CharacterPlayState => ({ ...state, liquids });

/** Sets the packs (containers under the paper doll) */
export const setPacks = (state: CharacterPlayState, packs: Packs): CharacterPlayState => ({ ...state, packs });

/** Sets the worn items (the paper doll) */
/** Sets the worn items; light sources taken off keep their fuel for the next time (stowFuel) */
export function setEquipped(state: CharacterPlayState, equipped: Equipped): CharacterPlayState {
  const { equipped: next, stowed } = stowFuel(state.equipped, equipped, state.stowedFuel);
  return { ...state, equipped: next, stowedFuel: stowed };
}

/** Sets the hours of fuel in a light source that is not in a slot */
export const setStowedFuel = (state: CharacterPlayState, ref: string, hours: number): CharacterPlayState => ({ ...state, stowedFuel: { ...(state.stowedFuel ?? {}), [ref]: Math.round(Math.max(0, Math.min(24, hours)) * 100) / 100 } });

/** Most doses one item may hold (Restorative Ointment: 1d4 + 1, at most 5) */
export const DOSES_MAX = 20;

/**
 * One dose of an item that holds several: the opened one has `opened` doses
 * left (play state `doses`), a fresh one starts with `fresh` (rolled from
 * `use.consume.doses`). `usedUp`: that was its last dose, so the item itself
 * is used up now (an inventory entry of kind `use`).
 */
export function nextDose(opened: number | undefined, fresh: number): { left: number; usedUp: boolean } {
  const left = (opened ?? clamp(Math.round(fresh), 1, DOSES_MAX)) - 1;
  return { left: Math.max(0, left), usedUp: left <= 0 };
}

/** Sets the doses left in the opened item; 0 removes it (none opened) */
export function setDoses(state: CharacterPlayState, ref: string, left: number): CharacterPlayState {
  const doses = { ...(state.doses ?? {}) };
  if (left > 0) doses[ref] = clamp(left, 1, DOSES_MAX);
  else delete doses[ref];
  return compact({ ...state, doses: Object.keys(doses).length > 0 ? doses : undefined });
}

/** Counts uses of an item line; returns the state and whether the line lost a stage (counter starts over) */
export function addWear(state: CharacterPlayState, key: string, points: number, durability: number): { state: CharacterPlayState; worn: boolean } {
  const total = (state.wear?.[key] ?? 0) + points;
  const worn = total >= durability;
  const { [key]: _old, ...rest } = state.wear ?? {};
  const next = worn ? (total - durability > 0 ? { ...rest, [key]: Math.min(WEAR_LIMITS.uses, total - durability) } : rest) : { ...rest, [key]: Math.min(WEAR_LIMITS.uses, total) };
  if (Object.keys(next).length > WEAR_LIMITS.lines) return { state, worn };
  return { state: withWear(state, next), worn };
}

/** Drops the counter of a line (its stage changed, the counter belongs to the old line) */
export function clearWear(state: CharacterPlayState, key: string): CharacterPlayState {
  if (!state.wear?.[key]) return state;
  const { [key]: _old, ...rest } = state.wear;
  return withWear(state, rest);
}

function withWear(state: CharacterPlayState, wear: Record<string, number>): CharacterPlayState {
  const { wear: _old, ...rest } = state;
  return Object.keys(wear).length > 0 ? { ...rest, wear } : rest;
}

/** Records a repair attempt that blocks the line until the given rest */
export function addRepair(state: CharacterPlayState, key: string, rest: 'short' | 'long'): CharacterPlayState {
  const repairs = { ...(state.repairs ?? {}), [key]: rest };
  if (Object.keys(repairs).length > WEAR_LIMITS.lines) return state;
  return { ...state, repairs };
}

function repairsAfter(state: CharacterPlayState, rest: 'short' | 'long'): CharacterPlayState {
  const { repairs, ...others } = state;
  if (!repairs) return state;
  const kept = rest === 'long' ? {} : Object.fromEntries(Object.entries(repairs).filter(([, until]) => until === 'long'));
  return Object.keys(kept).length > 0 ? { ...others, repairs: kept } : others;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The last booked encounter event (`encounter` of play states) and, from S4
 * on, the hit point track of the fight; null when malformed
 */
export function parseEncounterMarker(value: unknown): EncounterMarker | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'seq', 'track']) || typeof value.id !== 'string' || !UUID_PATTERN.test(value.id) || !isCount(value.seq, 1_000_000)) return null;
  if (value.track === undefined) return { id: value.id, seq: value.seq as number };
  const track = parseEncounterTrack(value.track);
  return track ? { id: value.id, seq: value.seq as number, track } : null;
}

/** The other open fights of a play state (`fights`); null when malformed */
export function parseBookedFights(value: unknown): BookedFight[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > FIGHTS_MAX) return null;
  const fights: BookedFight[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['id', 'seq']) || typeof item.id !== 'string' || !UUID_PATTERN.test(item.id) || !isCount(item.seq, 1_000_000)) return null;
    if (fights.some((other) => other.id === item.id)) return null;
    fights.push({ id: item.id, seq: item.seq });
  }
  return fights;
}
