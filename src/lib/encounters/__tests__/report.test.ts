import { describe, expect, it } from 'vitest';
import { editReport, parseEncounterReport, REPORT_LINES_MAX, REPORT_NOTE_MAX, type EncounterReport } from '../report';
import { buildReport, reportState } from '../reportState';
import { playerView } from '../conceal';
import { summarize } from '../summary';

const CHARACTER = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';

const report: EncounterReport = {
  v: 1,
  title: 'Ambush at the docks',
  result: 'victory',
  rounds: 3,
  xp: 100,
  fighters: [
    { pid: 'a1', name: 'Tamsin', side: 'players', kind: 'pc', characterId: CHARACTER, health: 'scratched', pc: { hp: 7, hpMax: 10, dying: false, dead: false } },
    { pid: 'b2', name: 'Bandit', side: 'enemies', kind: 'monster', health: 'defeated', image: { srd: 'monster/bandit/01a24f67-bae7-77a8-bb61-c224b3b185b0.webp' } },
  ],
  lines: [
    { seq: 12, pid: 'a1', target: 'b2', name: 'Shortsword', kind: 'attack', natural: 17, total: 22, critical: false, outcome: 'hit', applied: 6 },
    { seq: 15, pid: 'b2', target: 'a1', name: 'Hold Person', kind: 'save', natural: 0, total: 0, critical: false, outcome: 'none', applied: 0, save: { ability: 'wis', dc: 12, total: 15 } },
  ],
};

describe('encounter reports (S1b)', () => {
  it('round-trips through the state the history renders', () => {
    expect(buildReport(reportState(report))).toEqual(report);
    expect(parseEncounterReport(JSON.parse(JSON.stringify(report)))).toEqual(report);
  });

  it('gives the end screen what the fight gave it', () => {
    const summary = summarize(reportState(report));
    expect(summary.result).toBe('victory');
    expect(summary.characters.map((item) => [item.combatant.name, item.outcome, item.xp])).toEqual([['Tamsin', 'standing', 100]]);
    expect(summary.defeated.map((item) => item.name)).toEqual(['Bandit']);
    const fled = summarize(reportState({ ...report, escaped: true, fighters: [report.fighters[0], { ...report.fighters[1], health: 'bloodied' }] }));
    expect(fled.fled.map((item) => item.name)).toEqual(['Bandit']);
  });

  it('leaves out opponents still hidden from players', () => {
    const state = reportState(report);
    const hidden = { ...state, combatants: state.combatants.map((item) => (item.pid === 'b2' ? { ...item, hidden: true } : item)) };
    expect(buildReport(playerView(hidden)).fighters.map((item) => item.pid)).toEqual(['a1']);
  });

  it('keeps only the latest lines of a long fight', () => {
    const state = reportState(report);
    const many = { ...state, attacks: Array.from({ length: REPORT_LINES_MAX + 5 }, (_, index) => ({ ...state.attacks[0], seq: index + 1 })) };
    const built = buildReport(many);
    expect(built.lines).toHaveLength(REPORT_LINES_MAX);
    expect(built.lines[0].seq).toBe(6);
  });

  it('rejects unknown keys, bad values and other versions', () => {
    const bad: unknown[] = [
      { ...report, v: 2 },
      { ...report, extra: 1 },
      { ...report, result: 'draw' },
      { ...report, rounds: -1 },
      { ...report, fighters: [{ ...report.fighters[0], secret: 'ac 15' }] },
      { ...report, fighters: [{ ...report.fighters[0], characterId: 'y73hj5bsbn' }] },
      { ...report, fighters: [{ ...report.fighters[1], image: { srd: 'https://example.test/x.png' } }] },
      { ...report, lines: [{ ...report.lines[0], outcome: 'maybe' }] },
      { ...report, lines: [{ ...report.lines[1], save: { ability: 'wis', dc: 12, total: 15, half: true } }] },
      { ...report, lines: Array.from({ length: REPORT_LINES_MAX + 1 }, () => report.lines[0]) },
      null,
      'report',
    ];
    for (const value of bad) expect(parseEncounterReport(value)).toBeNull();
  });
});

describe('changing a past fight (plan 02, phase 3)', () => {
  it('keeps the first title and result beside the new ones, and the log and numbers as they were', () => {
    const edited = editReport(report, { title: ' Docks ', result: null, note: 'They let the bandit go.' });
    expect(edited).toMatchObject({ title: 'Docks', result: null, note: 'They let the bandit go.', edited: { title: report.title, result: 'victory' } });
    expect([edited.lines, edited.fighters, edited.xp, edited.rounds]).toEqual([report.lines, report.fighters, report.xp, report.rounds]);
    expect(parseEncounterReport(JSON.parse(JSON.stringify(edited)))).toEqual(edited);
    // A second change still remembers the very first values
    const again = editReport(edited, { title: 'Docks', result: 'defeat', note: '' });
    expect(again.edited).toEqual({ title: report.title, result: 'victory' });
    expect(again.note).toBeUndefined();
  });

  it('ends the mark when title and result are the first ones again', () => {
    const edited = editReport(report, { title: 'Docks', result: null, note: '' });
    expect(editReport(edited, { title: report.title, result: 'victory', note: '' })).toEqual(report);
  });

  it('remembers a fight that first ended without a result', () => {
    const draw = { ...report, result: null };
    const edited = editReport(draw, { title: draw.title, result: 'victory', note: '' });
    expect(edited.edited).toEqual({ result: null });
    expect(parseEncounterReport(edited)).toEqual(edited);
  });

  it('rejects bad places, notes and marks', () => {
    for (const bad of [{ place: '' }, { note: 'x'.repeat(REPORT_NOTE_MAX + 1) }, { edited: {} }, { edited: { result: 'draw' } }, { edited: { note: 'x' } }]) expect(parseEncounterReport({ ...report, ...bad })).toBeNull();
    expect(parseEncounterReport({ ...report, place: 'Harbor' })?.place).toBe('Harbor');
  });
});
