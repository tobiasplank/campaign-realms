/**
 * The order in which the owner's browser takes over a fight, with the real
 * hooks: the marker that says what is booked stays until nothing handed over
 * waits, and a request goes only once the sheet is stored. There is no
 * browser here, so a few lines stand in for React: state, refs and effects
 * whose dependencies changed, run after each render.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../../lib/crypto/identity';
import type { LoadedEncounter } from '../../../lib/encounters/client';
import type { EncounterEvent, PublicEvent } from '../../../lib/encounters/events';
import { markerOf } from '../../../lib/encounters/markers';
import { fightResult, resultRequest } from '../../../lib/encounters/result';
import type { PlayRequestBody, StoredPlayRequest } from '../../../lib/play/requests';
import { applyDamage, currentHp, emptyPlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { useOwnerPlayRequests } from '../../play/usePlayRequests';
import { useEncounterLink } from '../useEncounterLink';

const react = vi.hoisted(() => {
  type Slot = { value?: unknown; deps?: readonly unknown[]; stop?: (() => void) | void };
  let slots: Slot[] = [];
  let at = 0;
  let due: (() => void)[] = [];
  const next = (): Slot => (slots[at++] ??= {});
  const changed = (slot: Slot, deps?: readonly unknown[]) => !deps || !slot.deps || deps.some((dep, index) => !Object.is(dep, slot.deps?.[index]));
  const memo = (make: () => unknown, deps: readonly unknown[]) => {
    const slot = next();
    if (changed(slot, deps)) Object.assign(slot, { value: make(), deps });
    return slot.value;
  };
  return {
    dirty: false,
    reset() {
      slots = [];
    },
    render(component: () => void) {
      this.dirty = false;
      at = 0;
      due = [];
      component();
      for (const run of due) run();
    },
    hooks: {
      useMemo: memo,
      useCallback: (fn: unknown, deps: readonly unknown[]) => memo(() => fn, deps),
      useRef: (value: unknown) => memo(() => ({ current: value }), []),
      useState(initial: unknown) {
        const slot = next();
        if (!('value' in slot)) slot.value = initial;
        const set = memo(
          () => (to: unknown) => {
            slot.value = typeof to === 'function' ? to(slot.value) : to;
            react.dirty = true;
          },
          [],
        );
        return [slot.value, set];
      },
      useEffect(effect: () => void | (() => void), deps?: readonly unknown[]) {
        const slot = next();
        if (!changed(slot, deps)) return;
        slot.deps = deps;
        due.push(() => {
          slot.stop?.();
          slot.stop = effect();
        });
      },
    },
  };
});
const server = vi.hoisted(() => ({ requests: [] as StoredPlayRequest[], bodies: new Map<string, PlayRequestBody>(), log: [] as string[], fight: null as LoadedEncounter | null, unbooked: [] as unknown[] }));

vi.mock('react', async (original) => ({ ...(await original<object>()), ...react.hooks }));
vi.mock('../../../lib/ui/toast', () => ({ showToast: () => undefined }));
vi.mock('../../../lib/realtime/useRealtime', () => ({ useRealtime: () => undefined }));
vi.mock('../../../lib/encounters/useRunningFight', () => ({ useRunningFight: () => ({ loaded: server.fight, failed: false, reload: () => undefined }) }));
vi.mock('../../../lib/encounters/client', async (original) => ({
  ...(await original<object>()),
  loadPausedEncounters: async () => [],
  loadUnbookedEncounters: async () => server.unbooked,
  confirmBooking: async () => void server.log.push('confirmed'),
}));
vi.mock('../../../lib/play/requests', async (original) => ({
  ...(await original<object>()),
  fetchPlayRequests: async () => [...server.requests],
  openPlayRequest: async (_key: unknown, _character: unknown, _version: unknown, stored: StoredPlayRequest) => server.bodies.get(stored.id) ?? null,
  deletePlayRequests: async (_character: string, ids: string[]) => {
    server.requests = server.requests.filter((item) => !ids.includes(item.id));
    if (ids.length > 0) server.log.push('request removed');
  },
}));

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const FIGHT = '01a2425b-785b-7000-8000-0000000000e1';
const authority = { dmIds: new Set(['dm']), owners: new Map([[BRAM, 'player']]) };
const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: Array(9).fill(0), pact: null, hitDice: [], uses: [], freeCasts: [] };
const fightEvents: PublicEvent[] = [
  { t: 'start', title: 'Ambush' },
  { t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }] },
  { t: 'pchp', pid: 'bram', change: 'damage', amount: 4 },
];
const events = fightEvents.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: 'dm', scope: 'all', createdAt: '2026-12-22T10:00:00Z', event }));
const loaded = (unbooked: boolean): LoadedEncounter => ({
  encounter: null,
  ended: null,
  paused: [],
  unbooked: unbooked ? [{ id: FIGHT, characterId: BRAM, startedAt: '2026-12-22T10:00:00Z', endedAt: '2026-12-22T11:00:00Z', lastSeq: 3 }] : [],
  events,
  authority,
  unreadable: 0,
  locked: 0,
  lockedPublic: 0,
});

/** The character's page: what it shows, and `settled` as long as nothing waits to be stored */
const page = { state: emptyPlayState(), settled: true, asksRequests: true };
const update = (state: CharacterPlayState) => {
  page.state = state;
  page.settled = false;
  react.dirty = true;
};
const link = { campaignId: 'campaign', characterId: BRAM, identity: {} as Identity };
const stateKey = { key: new Uint8Array(32), keyVersion: 1 };
const Page = () => {
  useEncounterLink({ link, state: page.state, update, limits, enabled: true, settled: page.settled, bookedText: '' });
  useOwnerPlayRequests({ link, stateKey, state: page.state, limits, update, enabled: page.asksRequests, settled: page.settled, changedText: '' });
};
/** Renders until nothing changes any more */
async function settle(): Promise<void> {
  react.dirty = true;
  for (let quiet = 0; quiet < 5; ) {
    if (react.dirty) {
      react.render(Page);
      quiet = 0;
    } else quiet += 1;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}
const store = async () => {
  page.settled = true;
  await settle();
};
/** A DM role hands the fight over from the sheet it reads */
const handOver = (sheet: CharacterPlayState) => {
  const result = fightResult(sheet, limits, FIGHT, events, authority, BRAM);
  server.bodies.set('request', resultRequest(result, FIGHT, 3, result.after, 1));
  server.requests = [{ id: 'request', kind: 'change', keyVersion: 1, iv: '', ciphertext: '', senderId: 'dm', createdAt: '' }];
  server.fight = loaded(false);
  server.unbooked = [];
};
const seen = () => ({ hp: currentHp(page.state, limits), marked: markerOf(page.state, FIGHT) !== null });

describe('a fight handed over while the device takes it over', () => {
  beforeEach(() => {
    react.reset();
    Object.assign(page, { state: emptyPlayState(), settled: true, asksRequests: true });
    server.requests = [];
    server.log = [];
    server.fight = loaded(true);
    server.unbooked = [{ ...loaded(true).unbooked[0], loaded: loaded(true) }];
  });

  it('counts the damage once and keeps the marker until the request is gone', async () => {
    // The device's page asks for requests later than for the fight, as on a slow connection
    page.asksRequests = false;
    await settle();
    expect(seen()).toEqual({ hp: 26, marked: true });
    handOver(emptyPlayState());
    await store();
    expect(server.requests).toHaveLength(1);
    expect(seen()).toEqual({ hp: 26, marked: true });

    page.asksRequests = true;
    await settle();
    expect(seen()).toEqual({ hp: 26, marked: true });
    expect(server.log).not.toContain('request removed');
    await store();
    expect(server.log).toContain('request removed');
    // With the next load of the fights nothing waits any more
    server.fight = loaded(false);
    await settle();
    expect(seen()).toEqual({ hp: 26, marked: false });
  });

  it('takes the request over again when the page closed before the sheet was stored', async () => {
    handOver(emptyPlayState());
    await settle();
    expect(seen().hp).toBe(26);
    expect(server.requests).toHaveLength(1);
    react.reset();
    Object.assign(page, { state: applyDamage(emptyPlayState(), limits, 2), settled: true });
    await settle();
    expect(seen().hp).toBe(24);
    await store();
    expect(server.requests).toHaveLength(0);
  });

  it('confirms a fight it booked itself only once the sheet is stored', async () => {
    await settle();
    expect(server.log).toEqual([]);
    await store();
    expect(server.log).toEqual(['confirmed']);
  });
});
