/**
 * Reports of ended fights (plan 20261215_plan_session_one_feedback.md, S1b):
 * what everyone may read about a fight once it ended, kept as campaign
 * content of kind `encounter_report` (visibility `party`, id = the
 * encounter's id). Built from the players' view of the state, so opponents
 * still hidden, monster values, notes and loot never enter it. The history
 * reads reports, because the fight's events are evicted when the campaign's
 * quota fills up.
 */
import { clip, isInt, isObject } from '../validate';
import { ABILITIES, type Ability } from '../srd/schema';
import {
  ACTION_COSTS,
  ATTACK_NAME_MAX,
  ATTACK_OUTCOMES,
  COMBATANT_KINDS,
  COMBATANT_NAME_MAX,
  ENCOUNTER_RESULTS,
  HEALTH_STATES,
  HP_MAX,
  isPid,
  PLACE_MAX,
  parseCombatantImage,
  TITLE_MAX,
  type AttackOutcome,
  type CombatantImage,
  type CombatantKind,
  type EncounterResult,
  type HealthState,
} from './events';
import { ENCOUNTER_SIDES, XP_MAX, type EncounterSide } from './prepared';
import { emptyState, type ActRecord, type AttackRecord, type Combatant, type EncounterState } from './state';
import { isActAction } from '../play/standardActions';

/** Lines a report keeps: the latest ones, so a long fight stays within its size tier */
export const REPORT_LINES_MAX = 300;
/** Fighters a report keeps (the cap of combatants in a fight) */
export const REPORT_FIGHTERS_MAX = 60;

/** Characters of the public note */
export const REPORT_NOTE_MAX = 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROUNDS_MAX = 10_000;
const SEQ_MAX = 1_000_000;

export interface ReportFighter {
  pid: string;
  name: string;
  side: EncounterSide;
  kind: CombatantKind;
  characterId?: string;
  health: HealthState;
  /** Player characters: hit points at the end */
  pc?: { hp: number; hpMax: number; dying: boolean; dead: boolean };
  gaveUp?: true;
  image?: CombatantImage;
}

export interface ReportLine {
  seq: number;
  pid: string;
  target: string;
  name: string;
  kind: AttackRecord['kind'];
  natural: number;
  total: number;
  critical: boolean;
  outcome: AttackOutcome | 'pending';
  applied: number;
  heals?: true;
  save?: { ability: Ability; dc: number; total: number | null };
}

export interface EncounterReport {
  v: 1;
  title: string;
  result: EncounterResult | null;
  rounds: number;
  xp: number | null;
  /** The opponents got away in a pursuit */
  escaped?: true;
  fighters: ReportFighter[];
  lines: ReportLine[];
  /** Standard actions (S2); reports written before have none */
  acts?: ActRecord[];
  /** Where it happened, when players knew the place (plan 20261221_plan_next_stage/02, phase 3) */
  place?: string;
  /** A DM role's note for every member */
  note?: string;
  /**
   * What the report said before a DM role changed it, only for what differs
   * now; the log and the numbers never change
   */
  edited?: { title?: string; result?: EncounterResult | null };
}

/** What DM roles may change about a past fight */
export interface ReportEdit {
  title: string;
  result: EncounterResult | null;
  note: string;
}

/** The report with a DM role's changes; the first title and result stay beside them, and going back to them ends the mark */
export function editReport(report: EncounterReport, edit: ReportEdit): EncounterReport {
  const { note: _note, edited, ...rest } = report;
  const first = { title: edited?.title ?? report.title, result: edited?.result !== undefined ? edited.result : report.result };
  const title = clip(edit.title, TITLE_MAX);
  const note = clip(edit.note, REPORT_NOTE_MAX);
  const before = { ...(title !== first.title ? { title: first.title } : {}), ...(edit.result !== first.result ? { result: first.result } : {}) };
  return { ...rest, title, result: edit.result, ...(note ? { note } : {}), ...(Object.keys(before).length > 0 ? { edited: before } : {}) };
}

/** The report of an ended fight from the players' view of its state (`playerView`) */
export function buildReport(state: EncounterState): EncounterReport {
  const fighters = state.combatants.slice(0, REPORT_FIGHTERS_MAX).map((item): ReportFighter => ({
    pid: item.pid,
    name: clip(item.name, COMBATANT_NAME_MAX) || '?',
    side: item.side,
    kind: item.kind,
    ...(item.characterId ? { characterId: item.characterId } : {}),
    health: item.health,
    ...(item.pc ? { pc: { hp: item.pc.hp, hpMax: item.pc.hpMax, dying: item.pc.dying, dead: item.pc.dead } } : {}),
    ...(item.gaveUp ? { gaveUp: true as const } : {}),
    ...(item.image ? { image: item.image } : {}),
  }));
  const lines = state.attacks.slice(-REPORT_LINES_MAX).map((record): ReportLine => ({
    seq: record.seq,
    pid: record.pid,
    target: record.target,
    name: clip(record.name, ATTACK_NAME_MAX) || '?',
    kind: record.kind,
    natural: record.natural,
    total: record.total,
    critical: record.critical,
    outcome: record.outcome,
    applied: record.applied,
    ...(record.heals ? { heals: true as const } : {}),
    ...(record.save ? { save: { ability: record.save.ability, dc: record.save.dc, total: record.save.total } } : {}),
  }));
  return {
    v: 1,
    title: clip(state.title, TITLE_MAX),
    result: state.result,
    rounds: state.round,
    xp: state.xp,
    ...(state.pursuit?.quarry === 'opponents' && state.pursuit.outcome === 'escaped' ? { escaped: true as const } : {}),
    fighters,
    lines,
    ...(state.acts.length > 0 ? { acts: state.acts.slice(-REPORT_LINES_MAX).map((record) => ({ ...record })) } : {}),
    ...(state.brief?.place ? { place: state.brief.place } : {}),
  };
}

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);
const only = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every((key) => keys.includes(key));
const isName = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

function parseFighter(value: unknown): ReportFighter | null {
  if (!isObject(value) || !only(value, ['pid', 'name', 'side', 'kind', 'characterId', 'health', 'pc', 'gaveUp', 'image'])) return null;
  const { pid, name, side, kind, characterId, health, pc, gaveUp, image } = value;
  if (!isPid(pid) || !isName(name, COMBATANT_NAME_MAX) || !oneOf(ENCOUNTER_SIDES, side) || !oneOf(COMBATANT_KINDS, kind) || !oneOf(HEALTH_STATES, health)) return null;
  if (characterId !== undefined && (typeof characterId !== 'string' || !UUID.test(characterId))) return null;
  if (gaveUp !== undefined && gaveUp !== true) return null;
  let hp: ReportFighter['pc'];
  if (pc !== undefined) {
    if (!isObject(pc) || !only(pc, ['hp', 'hpMax', 'dying', 'dead']) || !isInt(pc.hp, 0, HP_MAX) || !isInt(pc.hpMax, 1, HP_MAX) || typeof pc.dying !== 'boolean' || typeof pc.dead !== 'boolean') return null;
    hp = { hp: pc.hp, hpMax: pc.hpMax, dying: pc.dying, dead: pc.dead };
  }
  const picture = image === undefined ? undefined : parseCombatantImage(image);
  if (picture === null) return null;
  return { pid, name, side, kind, ...(characterId ? { characterId } : {}), health, ...(hp ? { pc: hp } : {}), ...(gaveUp ? { gaveUp } : {}), ...(picture ? { image: picture } : {}) };
}

function parseLine(value: unknown): ReportLine | null {
  if (!isObject(value) || !only(value, ['seq', 'pid', 'target', 'name', 'kind', 'natural', 'total', 'critical', 'outcome', 'applied', 'heals', 'save'])) return null;
  const { seq, pid, target, name, kind, natural, total, critical, outcome, applied, heals, save } = value;
  if (!isInt(seq, 1, SEQ_MAX) || !isPid(pid) || !isPid(target) || !isName(name, ATTACK_NAME_MAX)) return null;
  if (!oneOf(['attack', 'save', 'effect'] as const, kind) || !isInt(natural, 0, 20) || !isInt(total, -100, 200) || typeof critical !== 'boolean') return null;
  if (!(outcome === 'pending' || oneOf(ATTACK_OUTCOMES, outcome)) || !isInt(applied, 0, HP_MAX)) return null;
  if (heals !== undefined && heals !== true) return null;
  let saved: ReportLine['save'];
  if (save !== undefined) {
    if (!isObject(save) || !only(save, ['ability', 'dc', 'total']) || !oneOf(ABILITIES, save.ability) || !isInt(save.dc, 1, 40) || !(save.total === null || isInt(save.total, -100, 200))) return null;
    saved = { ability: save.ability, dc: save.dc, total: save.total };
  }
  return { seq, pid, target, name, kind, natural, total, critical, outcome, applied, ...(heals ? { heals } : {}), ...(saved ? { save: saved } : {}) };
}

function parseAct(value: unknown): ActRecord | null {
  if (!isObject(value) || !only(value, ['seq', 'pid', 'action', 'target', 'cost'])) return null;
  const { seq, pid, action, target, cost } = value;
  if (!isInt(seq, 1, SEQ_MAX) || !isPid(pid) || !isActAction(action) || !oneOf(ACTION_COSTS, cost)) return null;
  if (target !== undefined && !isPid(target)) return null;
  return { seq, pid, action, ...(target !== undefined ? { target } : {}), cost };
}

function parseEdited(value: unknown): NonNullable<EncounterReport['edited']> | null {
  if (!isObject(value) || !only(value, ['title', 'result']) || Object.keys(value).length === 0) return null;
  const { title, result } = value;
  if (title !== undefined && (typeof title !== 'string' || title.length > TITLE_MAX)) return null;
  if (result !== undefined && result !== null && !oneOf(ENCOUNTER_RESULTS, result)) return null;
  return { ...(title !== undefined ? { title } : {}), ...(result !== undefined ? { result } : {}) };
}

/** Strict parser of a stored report; null on anything unexpected */
export function parseEncounterReport(value: unknown): EncounterReport | null {
  if (!isObject(value) || !only(value, ['v', 'title', 'result', 'rounds', 'xp', 'escaped', 'fighters', 'lines', 'acts', 'place', 'note', 'edited'])) return null;
  const { v, title, result, rounds, xp, escaped, fighters, lines, acts, place, note, edited } = value;
  if (v !== 1 || typeof title !== 'string' || title.length > TITLE_MAX) return null;
  if (!(result === null || oneOf(ENCOUNTER_RESULTS, result)) || !isInt(rounds, 0, ROUNDS_MAX) || !(xp === null || isInt(xp, 0, XP_MAX))) return null;
  if (escaped !== undefined && escaped !== true) return null;
  if (!Array.isArray(fighters) || fighters.length > REPORT_FIGHTERS_MAX || !Array.isArray(lines) || lines.length > REPORT_LINES_MAX) return null;
  const parsedFighters = fighters.map(parseFighter);
  const parsedLines = lines.map(parseLine);
  if (parsedFighters.some((item) => item === null) || parsedLines.some((item) => item === null)) return null;
  if (acts !== undefined && (!Array.isArray(acts) || acts.length > REPORT_LINES_MAX)) return null;
  const parsedActs = acts?.map(parseAct);
  if (parsedActs?.some((item) => item === null)) return null;
  if ((place !== undefined && !isName(place, PLACE_MAX)) || (note !== undefined && !isName(note, REPORT_NOTE_MAX))) return null;
  const parsedEdited = edited === undefined ? undefined : parseEdited(edited);
  if (parsedEdited === null) return null;
  return {
    v,
    title,
    result,
    rounds,
    xp,
    ...(escaped ? { escaped } : {}),
    fighters: parsedFighters as ReportFighter[],
    lines: parsedLines as ReportLine[],
    ...(parsedActs ? { acts: parsedActs as ActRecord[] } : {}),
    ...(place !== undefined ? { place } : {}),
    ...(note !== undefined ? { note } : {}),
    ...(parsedEdited ? { edited: parsedEdited } : {}),
  };
}

/** A read-only state from a report, so the end screen and the log render it as they render a fight */
export function reportState(report: EncounterReport): EncounterState {
  const combatants = report.fighters.map(
    (fighter, index): Combatant => ({
      pid: fighter.pid,
      name: fighter.name,
      side: fighter.side,
      kind: fighter.kind,
      ...(fighter.characterId ? { characterId: fighter.characterId } : {}),
      surprised: false,
      initiative: null,
      initMod: 0,
      dice: [],
      health: fighter.health,
      revealed: null,
      stats: null,
      hp: null,
      pc: fighter.pc ? { ...fighter.pc, temp: 0, conditions: [], deathSaves: { successes: 0, failures: 0 } } : null,
      pendingHp: 0,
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
      gaveUp: fighter.gaveUp ?? false,
      concChecks: [],
      joined: index,
      chase: null,
      image: fighter.image ?? null,
      spent: [],
      dodging: false,
      flees: false,
      hidden: false,
      creatureType: null,
      reported: 0,
      awaiting: false,
    }),
  );
  const attacks = report.lines.map(
    (line): AttackRecord => ({
      seq: line.seq,
      pid: line.pid,
      target: line.target,
      name: line.name,
      natural: line.natural,
      total: line.total,
      critical: line.critical,
      damage: line.applied,
      outcome: line.outcome,
      applied: line.applied,
      kind: line.kind,
      ...(line.heals ? { heals: true } : {}),
      ...(line.save ? { save: { ...line.save, half: false, natural: null } } : {}),
    }),
  );
  return {
    ...emptyState(),
    title: report.title,
    round: report.rounds,
    ended: true,
    result: report.result,
    xp: report.xp,
    combatants,
    attacks,
    acts: report.acts ?? [],
    brief: report.place ? { place: report.place } : null,
    pursuit: report.escaped
      ? { quarry: 'opponents', lead: 0, strainFrom: 0, round: 0, moves: [], last: [], obstacle: null, outcome: 'escaped', exhaustion: {}, history: [] }
      : null,
  };
}
