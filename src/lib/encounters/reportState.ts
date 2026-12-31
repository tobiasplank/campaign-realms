/**
 * From a fight to its report and back (plan 20261215_plan_session_one_feedback.md,
 * S1b): `buildReport` when a fight ends, `reportState` when the history shows
 * one. Beside `report.ts`, which every page that reads campaign content loads.
 */
import { clip } from '../validate';
import { ATTACK_NAME_MAX, COMBATANT_NAME_MAX, TITLE_MAX } from './events';
import { REPORT_FIGHTERS_MAX, REPORT_LINES_MAX, type EncounterReport, type ReportFighter, type ReportLine } from './report';
import { campOf } from './sides';
import { chaseEnds } from './pursuitState';
import { emptyState, type AttackRecord, type Combatant, type EncounterState } from './state';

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
  // Hidden opponents are no fighters of a report, so they are left out here too
  const listed = new Set(fighters.map((fighter) => fighter.pid));
  const runners = [...chaseEnds(state).values()].filter((end) => listed.has(end.pid)).map((end) => (end.by ? { ...end, by: end.by.filter((pid) => listed.has(pid)) } : end));
  const ended = state.chaseMarks.findLast((mark) => mark.kind === 'end');
  return {
    v: 1,
    title: clip(state.title, TITLE_MAX),
    result: state.result,
    rounds: state.round,
    xp: state.xp,
    ...(state.pursuit?.quarry === 'opponents' && state.pursuit.outcome === 'escaped' ? { escaped: true as const } : {}),
    ...(ended && runners.length > 0 ? { chase: { rounds: ended.rounds, ...(ended.round !== undefined ? { round: ended.round } : {}), runners } } : {}),
    fighters,
    lines,
    ...(state.acts.length > 0 ? { acts: state.acts.slice(-REPORT_LINES_MAX).map((record) => ({ ...record })) } : {}),
    ...(state.brief?.place ? { place: state.brief.place } : {}),
  };
}

/** A read-only state from a report, so the end screen and the log render it as they render a fight */
export function reportState(report: EncounterReport): EncounterState {
  const combatants = report.fighters.map(
    (fighter, index): Combatant => ({
      pid: fighter.pid,
      name: fighter.name,
      side: fighter.side,
      camp: campOf(fighter.side),
      faction: null,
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
      reports: [],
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
      away: false,
      arrives: null,
      there: true,
      acted: 0,
      gaveUp: fighter.gaveUp ?? false,
      concChecks: [],
      joined: index,
      chase: null,
      image: fighter.image ?? null,
      spent: [],
      dodging: false,
      wish: null,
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
    // After everything the report still lists
    chaseMarks: report.chase ? [{ seq: Math.max(0, ...report.lines.map((line) => line.seq), ...(report.acts ?? []).map((act) => act.seq)) + 1, kind: 'end', ...report.chase }] : [],
    pursuit: report.escaped
      ? { quarry: 'opponents', lead: 0, strainFrom: 0, round: 0, moves: [], last: [], obstacle: null, outcome: 'escaped', exhaustion: {}, history: [] }
      : null,
  };
}
