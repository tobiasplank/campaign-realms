import { describe, expect, it } from 'vitest';
import type { EncounterEvent } from '../events';
import { everFought, fightReader, readerAmong } from '../reader';

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const CORA = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const pc = (pid: string, characterId: string) => ({ pid, name: pid, side: 'players' as const, kind: 'pc' as const, characterId });
const join = (...combatants: ReturnType<typeof pc>[]): EncounterEvent => ({ seq: 1, authorId: 'dm', scope: 'all', createdAt: '2026-12-24T10:00:00Z', event: { t: 'join', combatants } });
const reads = (userId: string, owners: [string, string][], ...events: EncounterEvent[]) => [...fightReader({ events, authority: { dmIds: new Set(['dm']), owners: new Map(owners) } }, userId)];

describe('whom a fight calls "you"', () => {
  it('is the one own character, also after it left and joined again under another id', () => {
    expect(reads('ann', [[BRAM, 'ann'], [CORA, 'ben']], join(pc('p1', BRAM), pc('p2', CORA)))).toEqual(['p1']);
    expect(reads('ann', [[BRAM, 'ann']], join(pc('p1', BRAM)), join(pc('p9', BRAM)))).toEqual(['p1', 'p9']);
  });
  it('is nobody with two own characters, without one and for DM roles', () => {
    expect(reads('ann', [[BRAM, 'ann'], [CORA, 'ann']], join(pc('p1', BRAM)), join(pc('p2', CORA)))).toEqual([]);
    expect(reads('cat', [[BRAM, 'ann']], join(pc('p1', BRAM)))).toEqual([]);
    expect(reads('dm', [[BRAM, 'dm']], join(pc('p1', BRAM)))).toEqual([]);
  });
  it('leaves creatures without a character out', () => {
    expect([...readerAmong([{ pid: 'g1' }, pc('p1', BRAM)], () => true)]).toEqual(['p1']);
  });
  it('knows who has a character in the fight, not only in the campaign', () => {
    const authority = { dmIds: new Set(['dm']), owners: new Map([[BRAM, 'ann'], [CORA, 'ben']]) };
    expect(['ann', 'ben'].map((userId) => everFought({ events: [join(pc('p1', BRAM))], authority }, userId))).toEqual([true, false]);
  });
});
