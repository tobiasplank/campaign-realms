/**
 * Strict parsers of the encounter events (split from events.ts, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): only known keys, ranges and
 * sizes; anything else is null. What events carry (combatants, stats, dice) is
 * parsed in eventParts.ts, pursuits and grabbing in pursuitParse.ts.
 */
import { parseComplication, parseIdea, parseIdeaAnswer, parseObstruct } from './complicationEvents';
import { isLead, isStrainFrom, LEAD_MAX, PURSUIT_QUARRIES, type PursuitQuarry } from './pursuit';
import { parseBreak, parseChaseOff, parseGrab, parseMove, parsePlace, parsePlanned, parsePursuit, parseRoundEnd, parseRun, parseSight, parseSlip, parseSlipped, parseTableDie } from './pursuitParse';
import { ENCOUNTER_DESCRIPTION_MAX, parseSlides, XP_MAX } from './prepared';
import { DIFFICULTIES, type Difficulty } from './difficulty';
import { SURROUNDINGS } from './pursuitEvents';
import type { ToggleCondition } from '../play/conditions';
import { isFactionId, isRelation, parseFactions, parseRelations } from './factions';
import { isObject } from '../validate';
import { ACT_TARGETED, isActAction } from '../play/standardActions';
import { parseActionPaid, type ActionPaid } from '../play/paid';
import { isAbility, isCondition, isExtraCost, isInt, isPid, isText, only, parseCombatant, parseCombatantImage, parseDeathSaves, parseInitEntry, parseRewardPlan, parseRolled, parseStatsEntry, parseTargets, RESOURCE_KEY_MAX, type Unknown } from './eventParts';
import { naturalOf, parseDamage } from './eventRules';
import {
  ATTACK_NAME_MAX,
  ATTACK_OUTCOMES,
  COMBATANT_NAME_MAX,
  COMBATANTS_MAX,
  ENCOUNTER_RESULTS,
  HEALTH_STATES,
  HP_CHANGES,
  HP_MAX,
  LOBBY_MODES,
  PC_HP_CHANGES,
  PLACE_MAX,
  REROLL_KEEPS_IN_EVENTS,
  ROLL_LABEL_MAX,
  ROLL_MODES,
  ROUND_MAX,
  TITLE_MAX,
  type ActEvent,
  type ArriveEvent,
  type AttackEvent,
  type AttackMode,
  type AttackOutcome,
  type DmEvent,
  type EffectEvent,
  type EncounterResult,
  type ExtraCost,
  type FactionEvent,
  type HealthState,
  type HpChange,
  type InitEntry,
  type JoinedCombatant,
  type PcHpChange,
  type PublicEvent,
  type RerollEvent,
  type ReservedCombatant,
  type RollEvent,
  type SaveActionEvent,
  type StatsEntry,
} from './eventTypes';

/** Highest event number an event may name (`pcundo`, `applied`) */
const SEQ_MAX = 1_000_000;

function parseArrive(value: Unknown): ArriveEvent | null {
  if (!only(value, ['t', 'pids', 'round']) || !Array.isArray(value.pids) || value.pids.length === 0 || value.pids.length > COMBATANTS_MAX || !value.pids.every(isPid)) return null;
  if (new Set(value.pids).size !== value.pids.length || (value.round !== null && !isInt(value.round, 1, ROUND_MAX))) return null;
  return { t: 'arrive', pids: value.pids, round: value.round };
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

function parseAttack(value: Unknown): AttackEvent | null {
  if (!only(value, ['t', 'pid', 'target', 'name', 'mode', 'dice', 'mod', 'damage', 'later', 'level', 'conc', 'cost', 'ranged', 'more', 'paid', 'run']) || !isPaid(value.paid)) return null;
  const { pid, target, name, mode, dice, mod, damage, later } = value;
  if ((value.ranged !== undefined && value.ranged !== true) || (value.more !== undefined && value.more !== true) || (value.run !== undefined && !isInt(value.run, 1, 1_000_000))) return null;
  if (!isPid(pid) || !isPid(target) || !isText(name, ATTACK_NAME_MAX) || !(ROLL_MODES as readonly unknown[]).includes(mode) || !isInt(mod, -10, 30)) return null;
  if (!isLevel(value.level) || !isConc(value.conc) || !isCost(value.cost)) return null;
  const count = mode === 'normal' ? 1 : 2;
  if (!Array.isArray(dice) || dice.length !== count || !dice.every((die) => isInt(die, 1, 20))) return null;
  const attackMode = mode as AttackMode;
  const base = { t: 'attack' as const, pid, target, name, mode: attackMode, dice: dice as number[], mod, ...extras(value), ...(value.ranged ? { ranged: true as const } : {}), ...(value.more ? { more: true as const } : {}), ...(value.run !== undefined ? { run: value.run } : {}) };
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

function parseAct(value: Unknown): ActEvent | null {
  if (!only(value, ['t', 'pid', 'action', 'target', 'cost', 'paid']) || !isPaid(value.paid) || !isPid(value.pid) || !isActAction(value.action)) return null;
  if (value.target !== undefined && (!isPid(value.target) || !ACT_TARGETED.includes(value.action))) return null;
  if (value.cost !== undefined && value.cost !== 'bonus') return null;
  const paid = value.paid === undefined ? null : parseActionPaid(value.paid);
  return { t: 'act', pid: value.pid, action: value.action, ...(value.target !== undefined ? { target: value.target as string } : {}), ...(value.cost ? { cost: 'bonus' as const } : {}), ...(paid ? { paid } : {}) };
}

/** Events of factions, the same in both scopes */
function parseFactionEvent(value: Unknown): FactionEvent | null {
  if (value.t === 'factions') {
    const factions = only(value, ['t', 'factions', 'relations']) ? parseFactions(value.factions) : null;
    const relations = value.relations === undefined ? undefined : parseRelations(value.relations);
    return factions && relations !== null ? { t: 'factions', factions, ...(relations ? { relations } : {}) } : null;
  }
  if (value.t === 'belong') {
    const { faction, pids } = value;
    if (!only(value, ['t', 'faction', 'pids']) || !isFactionId(faction) || !Array.isArray(pids) || pids.length === 0 || pids.length > COMBATANTS_MAX || !pids.every(isPid)) return null;
    return new Set(pids).size === pids.length ? { t: 'belong', faction, pids } : null;
  }
  const { a, b, relation } = value;
  return only(value, ['t', 'a', 'b', 'relation']) && isFactionId(a) && isFactionId(b) && a !== b && isRelation(relation) ? { t: 'relate', a, b, relation } : null;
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
      return only(value, ['t', 'pid', 'owed']) && isPid(value.pid) && (value.owed === undefined || value.owed === true) ? { t: 'leave', pid: value.pid, ...(value.owed ? { owed: true } : {}) } : null;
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
      return only(value, ['t', 'pid', 'round', 'ends']) && isPid(value.pid) && isInt(value.round, 1, ROUND_MAX) && (value.ends === undefined || isInt(value.ends, 0, Number.MAX_SAFE_INTEGER))
        ? { t: 'turn', pid: value.pid, round: value.round, ...(value.ends !== undefined ? { ends: value.ends } : {}) }
        : null;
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
      if (!only(value, ['t', 'act', 'pid', 'mode', 'dice', 'mod', 'ability']) || (value.ability !== undefined && value.ability !== 'str' && value.ability !== 'dex') || !isInt(value.act, 1, 1_000_000) || !isPid(value.pid) || !(ROLL_MODES as readonly unknown[]).includes(value.mode) || !isInt(value.mod, -10, 30)) return null;
      const count = value.mode === 'normal' ? 1 : 2;
      if (!Array.isArray(value.dice) || value.dice.length !== count || !value.dice.every((die) => isInt(die, 1, 20))) return null;
      return { t: 'save', act: value.act, pid: value.pid, mode: value.mode as AttackMode, dice: value.dice as number[], mod: value.mod, ...(value.ability !== undefined ? { ability: value.ability } : {}) };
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
      return parseChaseOff(value);
    case 'pursuit':
      return parsePursuit(value);
    case 'run':
      return parseRun(value);
    case 'place':
      return parsePlace(value);
    case 'roundend':
      return parseRoundEnd(value);
    case 'sight':
      return parseSight(value);
    case 'slip':
      return parseSlip(value);
    case 'slipped':
      return parseSlipped(value);
    case 'complication':
      return parseComplication(value);
    case 'idea':
      return parseIdea(value);
    case 'ideaanswer':
      return parseIdeaAnswer(value);
    case 'obstruct':
      return parseObstruct(value);
    case 'grab':
      return parseGrab(value);
    case 'break':
      return parseBreak(value);
    case 'letgo':
      return only(value, ['t', 'by', 'target']) && isPid(value.by) && isPid(value.target) && value.by !== value.target ? { t: 'letgo', by: value.by, target: value.target } : null;
    case 'factions':
    case 'belong':
    case 'relate':
      return parseFactionEvent(value);
    case 'giveup':
      return only(value, ['t', 'pid', 'on', 'run']) && isPid(value.pid) && typeof value.on === 'boolean' && (value.run === undefined || (value.run === true && value.on))
        ? { t: 'giveup', pid: value.pid, on: value.on, ...(value.run ? { run: true as const } : {}) }
        : null;
    case 'away': {
      if (!only(value, ['t', 'pid', 'on', 'init']) || !isPid(value.pid) || typeof value.on !== 'boolean') return null;
      if (value.init === undefined) return { t: 'away', pid: value.pid, on: value.on };
      // Only whoever comes back rolls
      const entry = isObject(value.init) && value.init.pid === undefined && !value.on ? parseInitEntry({ ...value.init, pid: value.pid }) : null;
      return entry ? { t: 'away', pid: value.pid, on: false, init: { value: entry.value, dice: entry.dice, mod: entry.mod } } : null;
    }
    case 'arrive':
      return parseArrive(value);
    case 'flee':
      return only(value, ['t', 'pid', 'on']) && isPid(value.pid) && typeof value.on === 'boolean' ? { t: value.t, pid: value.pid, on: value.on } : null;
    case 'lobbymode': {
      const mode = LOBBY_MODES.find((item) => item === value.mode);
      return only(value, ['t', 'mode']) && mode ? { t: 'lobbymode', mode } : null;
    }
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
  if (value.t === 'arrive') return parseArrive(value);
  if (value.t === 'reserve') {
    if (!only(value, ['t', 'combatants', 'rolls']) || !Array.isArray(value.combatants) || value.combatants.length === 0 || value.combatants.length > COMBATANTS_MAX) return null;
    // Each with its round; player characters roll themselves, so their players always know
    const combatants = value.combatants.map(parseCombatant).filter((item): item is ReservedCombatant => item?.arrives !== undefined && item.kind !== 'pc');
    if (combatants.length !== value.combatants.length || new Set(combatants.map((item) => item.pid)).size !== combatants.length) return null;
    if (value.rolls === undefined) return { t: 'reserve', combatants };
    if (!Array.isArray(value.rolls) || value.rolls.length === 0 || value.rolls.length > COMBATANTS_MAX) return null;
    const rolls = value.rolls.map(parseInitEntry).filter((item) => item !== null);
    return rolls.length === value.rolls.length ? { t: 'reserve', combatants, rolls } : null;
  }
  if (value.t === 'stats') {
    if (!only(value, ['t', 'entries']) || !Array.isArray(value.entries) || value.entries.length === 0 || value.entries.length > COMBATANTS_MAX) return null;
    const entries = value.entries.map(parseStatsEntry);
    return entries.every((item) => item !== null) ? { t: 'stats', entries: entries as StatsEntry[] } : null;
  }
  if (value.t === 'planned') return parsePlanned(value);
  if (value.t === 'tabledie') return parseTableDie(value);
  if (value.t === 'ground') {
    const surroundings = SURROUNDINGS.find((item) => item === value.surroundings);
    return only(value, ['t', 'surroundings']) && surroundings ? { t: 'ground', surroundings } : null;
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
  if (value.t === 'factions' || value.t === 'belong' || value.t === 'relate') return parseFactionEvent(value);
  if (value.t === 'hp') {
    if (!only(value, ['t', 'pid', 'change', 'amount']) || !isPid(value.pid) || !(HP_CHANGES as readonly unknown[]).includes(value.change)) return null;
    const min = value.change === 'max' ? 1 : value.change === 'temp' ? 0 : 1;
    return isInt(value.amount, min, HP_MAX) ? { t: 'hp', pid: value.pid, change: value.change as HpChange, amount: value.amount } : null;
  }
  return null;
}
