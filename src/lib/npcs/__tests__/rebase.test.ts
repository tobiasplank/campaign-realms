/** Two members changed the same NPC with a stat block: what goes together, and what somebody has to decide */
import { describe, expect, it } from 'vitest';
import { catchUpStatBlock, rebaseStatBlockPlay } from '../rebase';
import { emptyStatBlockPlay, LEGENDARY_LIMIT, normalizeStatBlockPlay, restStatBlock, type NpcStatBlockPlay } from '../statBlock';
import type { MonsterData } from '../../srd/schema';

const FIGHT = '0190a000-0000-7000-8000-0000000000e1';
const base: NpcStatBlockPlay = { ...emptyStatBlockPlay(), damage: 10, legendaryActions: 1, used: { 'actions:fire breath': 1 } };
const from = (change: Partial<NpcStatBlockPlay>): NpcStatBlockPlay => ({ ...base, ...change });
const rebase = (mine: Partial<NpcStatBlockPlay>, theirs: Partial<NpcStatBlockPlay>) => rebaseStatBlockPlay(base, from(mine), from(theirs));

describe('rebaseStatBlockPlay', () => {
  it('takes over what the other one stored when nothing changed here', () => {
    const rested = restStatBlock(base);
    expect(rebaseStatBlockPlay(base, base, rested)).toEqual(rested);
    expect(rebase({}, { damage: 3, notes: 'Limps' })).toEqual(from({ damage: 3, notes: 'Limps' }));
  });

  it('puts changes of different fields together, also removed ones', () => {
    expect(rebase({ conditions: ['prone'], inLair: true }, { tempHp: 4, tempMax: 4 })).toEqual(from({ conditions: ['prone'], inLair: true, tempHp: 4, tempMax: 4 }));
    const noted = from({ notes: 'old' });
    expect(rebaseStatBlockPlay(noted, base, { ...noted, inLair: true })).toEqual(from({ inLair: true }));
  });

  it('adds up damage and what both spent', () => {
    expect(rebase({ damage: 14 }, { damage: 7 })?.damage).toBe(11);
    expect(rebase({ legendaryActions: 2 }, { legendaryActions: 2 })?.legendaryActions).toBe(3);
    expect(rebase({ legendaryActions: LEGENDARY_LIMIT }, { legendaryActions: LEGENDARY_LIMIT })?.legendaryActions).toBe(LEGENDARY_LIMIT);
    expect(rebase({ used: { ...base.used, 'item:srd:item:arrow': 60 } }, { used: { 'item:srd:item:arrow': 70 } })?.used).toEqual({ 'item:srd:item:arrow': 100 });
    expect(rebase({ used: undefined }, { used: { ...base.used, 'actions:web': 1 } })?.used).toEqual({ 'actions:web': 1 });
  });

  it('counts the damage of a fight once when two members booked it', () => {
    const booked = { damage: 14, encounter: { id: FIGHT, seq: 7 } };
    expect(rebase(booked, booked)).toEqual(from(booked));
    expect(rebase({ damage: 8 }, booked)).toEqual(from({ damage: 12, encounter: { id: FIGHT, seq: 7 } }));
  });

  it('merges worn items by entry and never adds up the same change of an amount', () => {
    const sword = { 'srd:item:scimitar|a': 1 };
    const shield = { 'srd:item:shield|a': 2 };
    expect(rebase({ wear: sword }, { wear: shield })?.wear).toEqual({ ...sword, ...shield });
    expect(rebaseStatBlockPlay(from({ wear: sword }), base, from({ wear: { ...sword, ...shield } }))?.wear).toEqual(shield);
    expect(rebaseStatBlockPlay(from({ wear: sword }), base, from({ wear: sword, inLair: true }))).toEqual(from({ inLair: true }));
    expect(rebase({ wear: sword }, { wear: sword })).toBeNull();
  });

  it('leaves it to the member when both set the same field differently', () => {
    expect(rebase({ notes: 'mine' }, { notes: 'theirs' })).toBeNull();
    expect(rebase({ conditions: ['prone'] }, { conditions: ['stunned'] })).toBeNull();
    expect(rebase({ notes: 'same' }, { notes: 'same' })?.notes).toBe('same');
  });
});

describe('catchUpStatBlock', () => {
  const key = new Uint8Array(32);
  const local = (mine: NpcStatBlockPlay, unsure: NpcStatBlockPlay[] = []) => ({ base, unsure, repeated: () => false, handle: { key, keyVersion: 1, revision: 3 }, mine: () => mine, normalize: (value: NpcStatBlockPlay) => value });

  it('is done when nothing changed here, and has something to store otherwise', () => {
    const theirs = { value: from({ damage: 0 }), handle: { key, keyVersion: 1, revision: 4 } };
    expect(catchUpStatBlock(local(base), theirs)).toMatchObject({ value: theirs.value, stored: true });
    expect(catchUpStatBlock(local(from({ inLair: true })), theirs)).toMatchObject({ value: from({ damage: 0, inLair: true }), stored: false });
    expect(catchUpStatBlock(local(base), { ...theirs, handle: { key, keyVersion: 1, revision: 3 } })).toBe('current');
    expect(catchUpStatBlock(local(base), { ...theirs, handle: { key, keyVersion: 2, revision: 4 } })).toBeNull();
  });

  it('knows a save of its own whose answer was lost', () => {
    const mine = from({ damage: 14 });
    expect(catchUpStatBlock(local(mine, [mine]), { value: mine, handle: { key, keyVersion: 1, revision: 4 } })).toMatchObject({ value: mine, stored: true });
  });
});

describe('normalizeStatBlockPlay', () => {
  it('spends no more than the stat block has', () => {
    const data = { hitPoints: { average: 12 }, sections: {} } as unknown as MonsterData;
    expect(normalizeStatBlockPlay(from({ damage: 500 }), data).damage).toBe(12);
    expect(normalizeStatBlockPlay(base, data).used).toEqual(base.used);
  });
});
