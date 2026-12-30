import { describe, expect, it } from 'vitest';
import { pastReward } from '../pastReward';
import type { ReportFighter } from '../report';

const fighter = (patch: Partial<ReportFighter>): ReportFighter => ({ pid: 'a', name: 'Wolf', side: 'enemies', kind: 'monster', health: 'defeated', ...patch });
const fight = { endedAt: '2026-12-29T20:00:00Z' };
const draw = (...fighters: ReportFighter[]) => ({ result: null, fighters });

describe('the reward of a past fight', () => {
  it('is open once an opponent was defeated, however the fight ended', () => {
    expect(pastReward(fight, draw(fighter({})), undefined)).toEqual({ state: 'open' });
    expect(pastReward(fight, { result: 'defeat', fighters: [fighter({})] }, undefined)).toEqual({ state: 'open' });
  });

  it('is open after a victory over opponents the report does not name', () => {
    expect(pastReward(fight, { result: 'victory', fighters: [] }, undefined)).toEqual({ state: 'open' });
  });

  it('is none where nobody was defeated or nothing is known', () => {
    expect(pastReward(fight, draw(fighter({ health: 'bloodied' })), undefined)).toBeNull();
    expect(pastReward(fight, draw(fighter({ side: 'players', kind: 'npc' })), undefined)).toBeNull();
    expect(pastReward(fight, draw(fighter({ kind: 'pc' })), undefined)).toBeNull();
    expect(pastReward(fight, undefined, undefined)).toBeNull();
  });

  it('is settled once it was handed out or skipped, also without a report', () => {
    const at = '2026-12-29T21:00:00Z';
    expect(pastReward(fight, draw(fighter({})), { id: 'x', at, skipped: false })).toEqual({ state: 'given', at });
    expect(pastReward(fight, undefined, { id: 'x', at, skipped: true })).toEqual({ state: 'skipped', at });
  });

  it('is never called open for fights from before distributions were noted', () => {
    expect(pastReward({ endedAt: '2026-12-20T20:00:00Z' }, draw(fighter({})), undefined)).toEqual({ state: 'untold' });
  });
});
