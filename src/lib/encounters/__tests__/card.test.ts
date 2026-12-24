import { describe, expect, it } from 'vitest';
import { cardSides, outcomeOf, reportOutcome, reportSides, strongestParticipant } from '../card';
import type { PreparedParticipant } from '../prepared';
import type { EncounterReport } from '../report';

const fighter = (pid: string, name: string, extra: Partial<Parameters<typeof cardSides>[0][number]> = {}) => ({ pid, name, side: 'enemies' as const, kind: 'monster' as const, health: 'unhurt' as const, image: null, ...extra });
const hero = fighter('p', 'Mira', { side: 'players', kind: 'pc' });

describe('what a fight card shows', () => {
  it('takes the opponent with the most hit points where they are known', () => {
    const sides = cardSides([hero, fighter('a', 'Wolf 1', { stats: { hpMax: 11 } }), fighter('b', 'Ogre', { stats: { hpMax: 68 } })]);
    expect(sides.lead?.pid).toBe('b');
    expect(sides.opponents).toBe(2);
    expect(sides.party.map((item) => item.pid)).toEqual(['p']);
  });

  it('takes the one of the rarest kind for players', () => {
    expect(cardSides([fighter('a', 'Wolf 1'), fighter('b', 'Wolf 2'), fighter('c', 'Ogre')]).lead?.pid).toBe('c');
  });

  it('shows nothing of opponents that are still hidden', () => {
    const all = cardSides([hero, fighter('a', 'Unknown', { hidden: true, image: { art: 'monster-undead' } })]);
    expect(all).toMatchObject({ lead: null, unknown: true, opponents: 1 });
    expect(cardSides([fighter('a', 'Unknown', { hidden: true }), fighter('b', 'Wolf')]).lead?.pid).toBe('b');
  });

  it('counts allies on neither side of the opponents', () => {
    expect(cardSides([hero, fighter('x', 'Guard', { side: 'allies' })])).toMatchObject({ opponents: 0, unknown: false, lead: null });
  });

  it('calls a report without opponents a fight against the unknown', () => {
    const report: EncounterReport = { v: 1, title: 'A', result: null, rounds: 1, xp: null, fighters: [], lines: [] };
    expect(reportSides(report).unknown).toBe(true);
    expect(outcomeOf(report.result)).toBe('draw');
    expect(outcomeOf('victory')).toBe('victory');
    expect(reportOutcome(report)).toBe('draw');
    // Nobody won a pursuit, but it isn't a draw either
    const chase = { rounds: 2, runners: [] };
    expect(reportOutcome({ result: null, chase })).toBe('pursuit');
    expect(reportOutcome({ result: 'defeat', chase })).toBe('defeat');
  });

  it('finds the strongest opponent of a prepared fight by XP', () => {
    const part = (ref: string, extra: Partial<PreparedParticipant> = {}): PreparedParticipant => ({ key: ref, source: 'srd', ref, count: 1, side: 'enemies', ...extra });
    const xp: Record<string, number> = { wolf: 50, ogre: 450, dragon: 5000 };
    const xpOf = (item: PreparedParticipant) => xp[item.ref] ?? 0;
    expect(strongestParticipant([part('wolf'), part('ogre'), part('dragon', { side: 'allies' })], xpOf, () => true)?.ref).toBe('ogre');
    // An NPC without a portrait leaves the picture to the next one
    expect(strongestParticipant([part('ogre'), part('wolf')], xpOf, (item) => item.ref === 'wolf')?.ref).toBe('wolf');
    expect(strongestParticipant([part('mira', { source: 'pc' })], xpOf, () => true)).toBeNull();
    expect(strongestParticipant([part('npc', { source: 'npc' })], xpOf, () => true)?.ref).toBe('npc');
  });
});
