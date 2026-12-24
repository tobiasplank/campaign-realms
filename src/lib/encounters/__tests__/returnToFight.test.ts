import { describe, expect, it } from 'vitest';
import type { EncounterEvent, PublicEvent } from '../events';
import { DEFAULT_PURSUIT_RULES as rules, roundRules } from '../pursuitRules';
import { chaseEnds, type EndChoice } from '../pursuitState';
import { comeBack, fightersAfter, returnToFight, unopposed } from '../returnToFight';
import { decidedResult, deriveState, nextTurn } from '../state';

const DM = 'dm-user';
const authority = { dmIds: new Set([DM]), owners: new Map<string, string>() };
const state = (...events: PublicEvent[]) =>
  deriveState(
    events.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: DM, scope: 'all', createdAt: '2026-12-24T10:00:00Z', event })),
    authority,
  );
const pids = ['mira', 'tam', 'guard'];
const runner = (pid: string, at: number) => ({ pid, at, speed: 30, breath: 3 });
/** Mira (18), Tam (17) and the guard (16); Mira's turn */
const chase: PublicEvent[] = [
  {
    t: 'join',
    combatants: [
      { pid: 'mira', name: 'Mira', side: 'players', kind: 'npc' },
      { pid: 'tam', name: 'Tam', side: 'players', kind: 'npc' },
      { pid: 'guard', name: 'Guard', side: 'enemies', kind: 'monster' },
    ],
  },
  { t: 'inits', rolls: pids.map((pid, index) => ({ pid, value: 18 - index, dice: [18 - index], mod: 0 })) },
  { t: 'pursuit', id: 'h1', quarry: ['mira', 'tam'], pursuers: ['guard'], runners: [runner('mira', 90), runner('tam', 90), runner('guard', 0)], rules: roundRules(rules) },
  { t: 'turn', pid: 'mira', round: 1 },
];
const picks = (...entries: [string, EndChoice][]) => new Map(entries);
const values: Record<string, number> = { mira: 3, tam: 9, guard: 20 };
const roll = ({ pid }: { pid: string }) => ({ value: values[pid], dice: [values[pid]], mod: 0 });
const away = (all: ReturnType<typeof state>) => all.combatants.filter((item) => item.away).map((item) => item.pid);

describe('back from a pursuit into the fight', () => {
  it('takes only who was sent back, and the pursuers', () => {
    const before = state(...chase);
    expect(fightersAfter(before, picks(['tam', 'open'])).map((item) => item.pid)).toEqual(['tam', 'guard']);
    const after = state(...chase, ...returnToFight(before, picks(['tam', 'open']), null));
    expect(after.track).toBeNull();
    expect(away(after)).toEqual(['mira']);
    // Mira had no choice, so nothing is said about her; her turn passes on
    expect(chaseEnds(after).get('mira')?.fate).toBeNull();
    expect([after.turn, after.round]).toEqual(['tam', 1]);
  });

  it('keeps the turn of whoever fights on, and its initiative', () => {
    const after = state(...chase, ...returnToFight(state(...chase), picks(['mira', 'open'], ['tam', 'caught']), null));
    expect([after.turn, after.round, after.turnSeq]).toEqual(['mira', 1, 4]);
    expect(away(after)).toEqual(['tam']);
    expect(after.combatants.map((item) => item.initiative)).toEqual([18, 17, 16]);
    expect(nextTurn(after)).toEqual({ pid: 'guard', round: 1 });
  });

  it('keeps an end another window entered in the meantime', () => {
    const lagging = returnToFight(state(...chase), picks(['tam', 'open']), null);
    const after = state(...chase, { t: 'place', places: [{ pid: 'mira', fate: 'stopped' }] }, ...lagging);
    expect(chaseEnds(after).get('mira')?.fate).toBe('stopped');
  });

  it('rolls anew for everyone in the fight, also after an order set by hand, and begins a new round', () => {
    const events: PublicEvent[] = [...chase, { t: 'order', pids: ['mira', 'tam', 'guard'] }];
    const after = state(...events, ...returnToFight(state(...events), picks(['mira', 'open'], ['tam', 'open']), roll));
    expect(after.combatants.map((item) => item.pid)).toEqual(['guard', 'tam', 'mira']);
    expect([after.turn, after.round]).toEqual(['guard', 2]);
  });

  it('leaves the initiative of whoever stays out alone', () => {
    const after = state(...chase, ...returnToFight(state(...chase), picks(['tam', 'open']), roll));
    expect(after.combatants.find((item) => item.pid === 'mira')?.initiative).toBe(18);
    expect(after.turn).toBe('guard');
  });

  it('begins the next round when the last one was closing', () => {
    const events: PublicEvent[] = [...chase, { t: 'turn', pid: 'guard', round: 2 }, { t: 'roundend', round: 2 }];
    const before = state(...events);
    expect(before.track?.closing).toBeTruthy();
    const after = state(...events, ...returnToFight(before, picks(['tam', 'open']), null));
    expect([after.turn, after.round]).toEqual(['tam', 3]);
  });

  it('names who fights on apart from the ends of the others', () => {
    const after = state(...chase, ...returnToFight(state(...chase), picks(['tam', 'open'], ['mira', 'caught']), null));
    expect(after.chaseMarks).toHaveLength(2);
    expect(after.chaseMarks.at(-1)).toMatchObject({ kind: 'end', runners: [{ pid: 'mira', fate: 'caught' }, { pid: 'guard', fate: null }], fights: ['tam'] });
    expect(chaseEnds(after).has('tam')).toBe(false);
  });

  it('leaves out a pursuer that turned back, without calling the fight won', () => {
    const events: PublicEvent[] = [...chase, { t: 'place', places: [{ pid: 'guard', fate: 'stopped' }] }];
    const before = state(...events);
    expect(unopposed(fightersAfter(state(...chase), picks(['tam', 'open'])))).toBe(false);
    expect(unopposed(fightersAfter(before, picks(['tam', 'open'])))).toBe(true);
    const back = returnToFight(before, picks(['tam', 'open']), null);
    const after = state(...events, ...back);
    expect(away(after)).toEqual(['mira', 'guard']);
    expect(chaseEnds(after).get('guard')?.fate).toBe('stopped');
    expect(decidedResult(after)).toBeNull();
    const guard = after.combatants.find((item) => item.pid === 'guard')!;
    const joined = state(...events, ...back, ...comeBack(after, guard, null));
    expect(away(joined)).toEqual(['mira']);
    expect(chaseEnds(joined).has('guard')).toBe(false);
  });

  it('says nothing without a pursuit', () => {
    expect(returnToFight(state(...chase.slice(0, 2)), picks(), null)).toEqual([]);
  });
});

describe('joining the fight later', () => {
  const events = [...chase, ...returnToFight(state(...chase), picks(['tam', 'open'], ['mira', 'escaped']), null)];
  const mira = (all: ReturnType<typeof state>) => all.combatants.find((item) => item.pid === 'mira')!;

  it('comes back with the initiative it had, and its escape no longer counts', () => {
    const out = state(...events);
    expect(chaseEnds(out).get('mira')?.fate).toBe('escaped');
    const after = state(...events, ...comeBack(out, mira(out), null));
    expect(mira(after)).toMatchObject({ away: false, initiative: 18 });
    expect(chaseEnds(after).has('mira')).toBe(false);
    expect(after.turn).toBe('tam');
  });

  it('comes back with a new roll at its new place, also after an order set by hand', () => {
    const fixed: PublicEvent[] = [...events, { t: 'order', pids: ['mira', 'tam', 'guard'] }];
    const out = state(...fixed);
    const after = state(...fixed, ...comeBack(out, mira(out), roll));
    expect(after.combatants.map((item) => item.pid)).toEqual(['tam', 'guard', 'mira']);
    expect(mira(after)).toMatchObject({ away: false, initiative: 3 });
  });
});
