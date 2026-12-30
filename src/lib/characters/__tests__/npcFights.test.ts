import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';
import type { LoadedEncounter } from '../../encounters/client';
import type { EncounterEvent, PublicEvent } from '../../encounters/events';
import { emptyPlayState } from '../../play/state';
import type { NpcBlocker } from '../npcBlockers';

const load = vi.hoisted(() => vi.fn());
const play = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('../client', async (original) => ({ ...(await original<typeof import('../client')>()), openOwnSection: async () => (play.value ? { ok: true, value: play.value } : { ok: false, reason: 'missing' }) }));
vi.mock('../../encounters/client', async (original) => ({ ...(await original<typeof import('../../encounters/client')>()), loadRunningEncounter: load }));

const { withoutAbsent } = await import('../npcFights');

const ASH = '0193a1b2-0000-7000-8000-00000000c0de';
const BRAM = '0193a1b2-0000-7000-8000-00000000c0df';
const CAMPAIGN = '0193a1b2-0000-7000-8000-000000000001';
const FIGHT = '0193a1b2-0000-7000-8000-0000000000f1';
const OTHER = '0193a1b2-0000-7000-8000-0000000000f2';
const identity = { userId: '0193a1b2-0000-7000-8000-0000000000aa' } as Identity;

const events = (...list: PublicEvent[]): EncounterEvent[] => list.map((event, index) => ({ seq: index + 1, authorId: identity.userId, scope: 'all', createdAt: '2026-12-23T15:31:00Z', event }));
const start: PublicEvent = { t: 'start', title: 'Ambush' };
const joins = (characterId: string): PublicEvent => ({ t: 'join', combatants: [{ pid: 'p1', name: 'X', side: 'players', kind: 'pc', characterId }] });

const fight = (list: EncounterEvent[], more: Partial<LoadedEncounter> = {}): LoadedEncounter => ({
  encounter: null,
  ended: null,
  loot: null,
  lootSkipped: null,
  paused: [{ id: FIGHT, startedAt: '2026-12-23T15:00:00Z', pausedAt: '2026-12-23T15:31:00Z' }],
  unbooked: [],
  events: list,
  authority: { dmIds: new Set([identity.userId]), owners: new Map() },
  unreadable: 0,
  locked: 0,
  lockedPublic: 0,
  ...more,
});

const paused: NpcBlocker = { reason: 'fight_paused', refId: FIGHT };
const running: NpcBlocker = { reason: 'fight_running', refId: FIGHT };
const unsure = { blockers: [{ reason: 'fight_unsure', refId: FIGHT }], absent: [] };
const check = (blockers: NpcBlocker[], untracked = [FIGHT]) => withoutAbsent({ blockers, untracked }, CAMPAIGN, identity, { id: ASH, sections: {} });

// A function given back would run after each test
beforeEach(() => {
  load.mockReset();
  play.value = null;
});

describe('open fights', () => {
  it('do not hold back a character that never joined them', async () => {
    load.mockResolvedValue(fight(events(start, joins(BRAM))));
    expect(await check([paused])).toEqual({ blockers: [], absent: [{ id: FIGHT, seq: 2 }] });
    expect(load).toHaveBeenCalledWith(CAMPAIGN, identity, FIGHT);
  });

  it('are read as the running one, which the server does not send by id', async () => {
    load.mockResolvedValue(fight(events(start, joins(BRAM)), { encounter: { id: FIGHT, startedAt: '', startedBy: null }, paused: [] }));
    expect(await check([running])).toEqual({ blockers: [], absent: [{ id: FIGHT, seq: 2 }] });
    expect(load).toHaveBeenCalledWith(CAMPAIGN, identity);
  });

  it('hold back everyone who is still in, also after fleeing or falling', async () => {
    load.mockResolvedValue(fight(events(start, joins(ASH), { t: 'pchp', pid: 'p1', change: 'damage', amount: 99 })));
    expect(await check([paused])).toEqual({ blockers: [paused], absent: [] });
  });

  it('let a character go that was taken out, with bookings or without', async () => {
    for (const leave of [{ t: 'leave', pid: 'p1' }, { t: 'leave', pid: 'p1', owed: true }] satisfies PublicEvent[]) {
      load.mockResolvedValue(fight(events(start, joins(ASH), leave)));
      expect(await check([paused])).toEqual({ blockers: [], absent: [{ id: FIGHT, seq: 3 }] });
    }
  });

  it('wait until the sheet has what happened before the character was taken out', async () => {
    load.mockResolvedValue(fight(events(start, joins(ASH), { t: 'pchp', pid: 'p1', change: 'damage', amount: 5 }, { t: 'leave', pid: 'p1', owed: true })));
    expect(await check([paused])).toEqual({ blockers: [{ reason: 'fight_result', refId: FIGHT }], absent: [] });
    play.value = { ...emptyPlayState(), encounter: { id: FIGHT, seq: 3 } };
    expect(await check([paused])).toEqual({ blockers: [], absent: [{ id: FIGHT, seq: 4 }] });
  });

  it('stay in the way, without a claim, when they are not read as a whole', async () => {
    const list = events(start, joins(BRAM), { t: 'leave', pid: 'p1' });
    const incomplete: LoadedEncounter[] = [
      fight(list, { locked: 1, unreadable: 1 }),
      fight(list, { unreadable: 1 }),
      // A number is missing, or nothing arrived
      fight([list[0], list[2]]),
      fight([]),
      // Another fight than the one asked about
      fight(list, { paused: [] }),
    ];
    for (const loaded of incomplete) {
      load.mockResolvedValue(loaded);
      expect(await check([paused])).toEqual(unsure);
    }
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    load.mockRejectedValue(new Error('offline'));
    expect(await check([paused])).toEqual(unsure);
    errors.mockRestore();
  });

  it('are the only ones read', async () => {
    const blockers: NpcBlocker[] = [paused, { reason: 'fight_result', refId: OTHER }, { reason: 'trade', refId: BRAM }];
    expect(await check(blockers, [])).toEqual({ blockers, absent: [] });
    expect(await check([{ reason: 'fight_result', refId: OTHER }], [OTHER])).toEqual({ blockers: [{ reason: 'fight_result', refId: OTHER }], absent: [] });
    expect(load).not.toHaveBeenCalled();
  });
});
