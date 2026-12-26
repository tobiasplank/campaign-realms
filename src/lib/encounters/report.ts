/**
 * Reports of ended fights (plan 20261215_plan_session_one_feedback.md, S1b):
 * what everyone may read about a fight once it ended, kept as campaign
 * content of kind `encounter_report` (visibility `party`, id = the
 * encounter's id). Built from the players' view of the state, so opponents
 * still hidden, monster values, notes and loot never enter it. The history
 * reads reports, because the fight's events are evicted when the campaign's
 * quota fills up. Building one from a fight and showing one as a fight stand in
 * `reportState.ts`: this parser is on every page that reads campaign content,
 * the state of a fight is not.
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
  RUNNER_FATES,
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
import type { ActRecord, AttackRecord, ChaseEnd } from './stateTypes';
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
  /** How a pursuit on the distance track ended for whoever was on it (plan 20261221_plan_next_stage/05, phase 5) */
  chase?: { rounds: number; round?: number; runners: ChaseEnd[] };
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

function parseChaseEnd(value: unknown): ChaseEnd | null {
  if (!isObject(value) || !only(value, ['pid', 'side', 'fate', 'round', 'by'])) return null;
  const { pid, side, fate, round, by } = value;
  if (!isPid(pid) || !oneOf(['quarry', 'pursuer'] as const, side) || !(fate === null || oneOf(RUNNER_FATES, fate)) || (round !== undefined && !isInt(round, 1, ROUNDS_MAX))) return null;
  if (by !== undefined && (!Array.isArray(by) || by.length > REPORT_FIGHTERS_MAX || !by.every(isPid))) return null;
  return { pid, side, fate, ...(round !== undefined ? { round } : {}), ...(by !== undefined ? { by } : {}) };
}

function parseChase(value: unknown): NonNullable<EncounterReport['chase']> | null {
  if (!isObject(value) || !only(value, ['rounds', 'round', 'runners']) || !isInt(value.rounds, 1, ROUNDS_MAX) || (value.round !== undefined && !isInt(value.round, 1, ROUNDS_MAX)) || !Array.isArray(value.runners) || value.runners.length === 0 || value.runners.length > REPORT_FIGHTERS_MAX) return null;
  const runners = value.runners.flatMap((item) => parseChaseEnd(item) ?? []);
  return runners.length === value.runners.length ? { rounds: value.rounds, ...(value.round !== undefined ? { round: value.round } : {}), runners } : null;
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
  if (!isObject(value) || !only(value, ['v', 'title', 'result', 'rounds', 'xp', 'escaped', 'chase', 'fighters', 'lines', 'acts', 'place', 'note', 'edited'])) return null;
  const { v, title, result, rounds, xp, escaped, fighters, lines, acts, place, note, edited } = value;
  if (v !== 1 || typeof title !== 'string' || title.length > TITLE_MAX) return null;
  if (!(result === null || oneOf(ENCOUNTER_RESULTS, result)) || !isInt(rounds, 0, ROUNDS_MAX) || !(xp === null || isInt(xp, 0, XP_MAX))) return null;
  if (escaped !== undefined && escaped !== true) return null;
  const chase = value.chase === undefined ? undefined : parseChase(value.chase);
  if (chase === null) return null;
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
    ...(chase ? { chase } : {}),
    fighters: parsedFighters as ReportFighter[],
    lines: parsedLines as ReportLine[],
    ...(parsedActs ? { acts: parsedActs as ActRecord[] } : {}),
    ...(place !== undefined ? { place } : {}),
    ...(note !== undefined ? { note } : {}),
    ...(parsedEdited ? { edited: parsedEdited } : {}),
  };
}
