/** Changes to NPCs are booked also when the code for it arrives late, even after the fight is over */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import type { LoadedEncounter } from '../../../lib/encounters/client';
import type { DmEvent, EncounterEvent, PublicEvent } from '../../../lib/encounters/events';
import type { NpcWork } from '../../../lib/encounters/npcBooking';
import { emptyStatBlockPlay, type NpcStatBlockPlay } from '../../../lib/npcs/statBlock';

const NPC = '01a24f67-bae7-77a8-bb61-c224b3b18500';
const ENCOUNTER = '01a2425b-785b-7000-8000-0000000000e1';
const DM = 'dm-user';
const world = vi.hoisted(() => ({ play: null as unknown, saves: 0, conflicts: 0, former: undefined as unknown }));

vi.mock('../../../lib/npcs/client', () => ({
  fetchNpcs: async () => ({ records: [{ id: NPC, settings: { combat: 'statblock' } }] }),
  openNpcSection: async () => ({ ok: false }),
  openNpcSectionWith: async (_record: unknown, section: string) => ({ ok: true, value: section === 'sheet' ? { statBlock: { hitPoints: { average: 20 } } } : world.play, handle: {}, ...(section === 'state' && world.former ? { former: world.former } : {}) }),
}));
vi.mock('../../../lib/npcs/saving', () => ({
  saveNpcSection: async (_campaign: string, _npc: string, _section: string, next: unknown) => {
    world.play = next;
    world.saves++;
  },
}));
const reloadFight = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/encounters/liveFight', () => ({ reloadFight }));
vi.mock('../../../lib/play/companions', async (original) => ({ ...(await original<object>()), creatureMaxHp: () => 20 }));

const { lateBooker, mayChangeNpcs } = await import('../useNpcBooking');

const authority = { dmIds: new Set([DM]), owners: new Map<string, string>() };
type Sent = PublicEvent | DmEvent;
const start: Sent[] = [
  { t: 'start', title: 'Ambush' },
  { t: 'join', combatants: [{ pid: 'hale', name: 'Hale', side: 'allies', kind: 'npc' }] },
];
const join: Sent[] = [...start, { t: 'stats', entries: [{ pid: 'hale', ac: 10, hpMax: 20, initMod: 0, npcId: NPC }] }];
const hit = (amount: number): Sent => ({ t: 'hp', pid: 'hale', change: 'damage', amount });
/** The running fight after these events; `null`: it is over */
const fight = (events: Sent[] | null): LoadedEncounter =>
  ({
    encounter: events && { id: ENCOUNTER },
    ended: events ? null : { id: ENCOUNTER },
    paused: [],
    unbooked: [],
    events: (events ?? []).map((event, index): EncounterEvent => ({ seq: index + 1, authorId: DM, scope: event.t === 'stats' || event.t === 'hp' ? 'gm' : 'all', createdAt: '2027-01-01T10:00:00Z', event })),
    authority,
    locked: 0,
  }) as unknown as LoadedEncounter;
const work = (loaded: LoadedEncounter): NpcWork => ({ campaignId: 'campaign', identity: {} as Identity, keys: {} as CampaignKeys, loaded, sources: [] });
const damage = () => (world.play as NpcStatBlockPlay).damage;

beforeEach(() => {
  world.play = emptyStatBlockPlay();
  world.saves = 0;
  world.former = undefined;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('booking changes to NPCs', () => {
  const real = () => import('../../../lib/encounters/npcBooking');
  /** What the page does with every state it shows */
  const page = (book: (work: NpcWork) => void) => (loaded: LoadedEncounter) => {
    if (mayChangeNpcs(loaded)) book(work(loaded));
  };

  it('books a hit from before the code was there, also when the fight ended meanwhile', async () => {
    let arrive = (): void => undefined;
    const gate = new Promise<void>((resolve) => (arrive = resolve));
    const show = page(lateBooker(() => gate.then(real), vi.fn()));
    show(fight([...join]));
    show(fight([...join, hit(5)]));
    show(fight([...join, hit(5), hit(3)]));
    show(fight(null));
    expect([damage(), world.saves]).toEqual([0, 0]);
    arrive();
    await vi.waitFor(() => expect(damage()).toBe(8));
    expect(world.saves).toBe(2);
  });

  it('asks for the code as soon as a fight has an NPC, and never without one', () => {
    const load = vi.fn(real);
    const show = page(lateBooker(load, vi.fn()));
    show(fight(start));
    show(fight(null));
    expect(load).not.toHaveBeenCalled();
    show(fight([...join]));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('tells once that the code could not be had, and keeps what it missed for the next try', async () => {
    let online = false;
    const told = vi.fn();
    const show = page(lateBooker(() => (online ? real() : Promise.reject(new TypeError('offline'))), told));
    show(fight([...join]));
    show(fight([...join, hit(5)]));
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    online = true;
    show(fight([...join, hit(5), hit(3)]));
    await vi.waitFor(() => expect(damage()).toBe(8));
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('leaves an NPC alone whose author is gone and nobody confirmed', async () => {
    world.former = { state: 'unconfirmed', by: 'Ole' };
    const { npcBooker } = await real();
    await npcBooker()(work(fight([...join, hit(5)])));
    expect(world.saves).toBe(0);
    world.former = { state: 'confirmed', by: 'Ole' };
    await npcBooker()(work(fight([...join, hit(5)])));
    expect(damage()).toBe(5);
  });

  it('books earlier hits once a DM confirmed the NPC, without another change in the fight', async () => {
    vi.useFakeTimers();
    try {
      reloadFight.mockClear();
      world.former = { state: 'unconfirmed', by: 'Ole' };
      const book = (await real()).npcBooker();
      await book(work(fight([...join, hit(5)])));
      await book(work(fight([...join, hit(5)])));
      vi.advanceTimersByTime(30_000);
      expect([reloadFight.mock.calls.length, damage()]).toEqual([1, 0]);
      world.former = { state: 'vouched', by: 'Mira' };
      await book(work(fight([...join, hit(5)])));
      await book(work(fight([...join, hit(5)])));
      expect([damage(), world.saves]).toEqual([5, 1]);
      vi.advanceTimersByTime(60_000);
      expect(reloadFight).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('books them also when the fight ends right after', async () => {
    world.former = { state: 'unconfirmed', by: 'Ole' };
    const book = (await real()).npcBooker();
    const events = [...join, hit(5)];
    await book(work(fight(events)));
    world.former = undefined;
    await book(work({ ...fight(events), encounter: null, ended: { id: ENCOUNTER } } as unknown as LoadedEncounter));
    expect(damage()).toBe(5);
  });
});
