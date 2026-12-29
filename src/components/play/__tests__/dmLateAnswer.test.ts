/**
 * A DM role at a player's sheet whose request arrives, but whose answer comes
 * late: the page loads the sheet by itself with the real hooks, only after the
 * signals of the campaign and after what the hooks ask for.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import { applyPlayPatch, type PlayOutcome, type PlayRequestBody } from '../../../lib/play/requests';
import type { ChangeSender } from '../../../lib/play/sendChange';
import { emptyPlayState, normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { useDmChanges, type ChangesWait, type OpenedPlayState } from '../../character/useDmChanges';
import { useReviewRecord } from '../../character/useReviewRecord';
import { useExternal } from '../useExternal';
import { usePlayState, type PlayStateStore } from '../usePlayState';
import { fakeDocument } from './fakeReact';

const page = await vi.hoisted(async () => (await import('./fakeReact')).fakePage());
/** The server: the stored state, the requests and what became of them */
const server = vi.hoisted(() => ({ state: null as unknown, revision: 1, outcomes: new Map<string, unknown>(), loads: 0, signal: () => {} }));
vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
vi.mock('../../../lib/characters/client', () => ({ fetchCampaignCharacter: async () => (server.loads++, { ...record, value: server.state, revision: server.revision }) }));
vi.mock('../../../lib/play/requests', async (original) => ({
  ...(await original<object>()),
  fetchPlayOutcomes: async (_id: string, ids: string[]) => Object.fromEntries(ids.map((id) => [id, server.outcomes.get(id) ?? 'unknown'])),
}));
vi.mock('../../../lib/realtime/useRealtime', () => ({ useRealtime: (campaign: string | null, _tables: unknown, reload: () => void) => void (campaign && (server.signal = reload)) }));

const record = { id: 'c', campaignId: 'k', publicId: 'p' } as CampaignCharacterRecord;
const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: [2, 0, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [{ die: 8, count: 3 }], uses: [], freeCasts: [] };
const start: CharacterPlayState = { ...emptyPlayState(), damage: 4 };
const bodies = new Map<string, PlayRequestBody>();
/** What the way to the server does with a request that arrived */
let answer: () => Promise<void>;
const sender: ChangeSender = {
  seal: async (body, id) => {
    bodies.set(id, body);
    return { id, keyVersion: 1, iv: '', ciphertext: '' };
  },
  post: async ({ id }) => {
    if (!server.outcomes.has(id)) server.outcomes.set(id, 'waiting' satisfies PlayOutcome);
    await answer();
  },
  outcomes: async (ids) => Object.fromEntries(ids.map((id) => [id, (server.outcomes.get(id) ?? 'unknown') as PlayOutcome])),
};

let play: PlayStateStore;
let waiting: ChangesWait;
let opened: OpenedPlayState | null = null;
let from: unknown = null;
const draw = () => {
  for (let round = 0; round < 3; round++)
    page.render(() => {
      const loaded = useReviewRecord(record, true);
      if (from !== loaded.record) {
        from = loaded.record;
        const { value = start, revision = 1 } = loaded.record as { value?: CharacterPlayState; revision?: number };
        opened = { value, handle: { key: new Uint8Array(32), keyVersion: 1, revision }, outcomes: loaded.outcomes };
      }
      const changes = useDmChanges(opened, sender, loaded.reload);
      loaded.open.current = changes.open;
      waiting = changes.waiting;
      play = usePlayState({ keyVersion: 1, initial: normalizePlayState(start, limits), handle: opened!.handle, limits, enabled: true, store: changes.store });
      useExternal(changes.external, limits, play.update);
    });
};
/** Time goes by, the page draws as answers come */
const pass = async (ms: number) => {
  for (let gone = 0; gone < ms; gone += 100) {
    await vi.advanceTimersByTimeAsync(100);
    draw();
  }
};
/** The player's device stores this and removes what it took over; the campaign hears of it once */
const stores = (value: CharacterPlayState) => {
  server.state = value;
  server.revision++;
  server.signal();
};
const takesOver = () => {
  let value = server.state as CharacterPlayState;
  for (const [id, outcome] of server.outcomes) {
    const body = bodies.get(id);
    if (outcome !== 'waiting' || body?.kind !== 'change') continue;
    value = applyPlayPatch(value, body.patch, body.merge) ?? value;
    server.outcomes.set(id, 'applied');
  }
  stores(value);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('document', fakeDocument());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.assign(server, { state: start, revision: 1, loads: 0 });
  answer = async () => undefined;
  draw();
});
afterEach(() => {
  page.reset();
  bodies.clear();
  server.outcomes.clear();
  opened = from = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const lost = () => {
  let first = true;
  return async () => {
    if (first) {
      first = false;
      throw new Error('no answer');
    }
  };
};
const slow = () => () => new Promise<void>((resolve) => setTimeout(resolve, 4000));

it.each([['gets lost', lost], ['takes four seconds', slow]])('shows what the player did after a change whose answer %s, and the next hit counts from there', async (_what, how) => {
  answer = how();
  play.update({ ...play.state, damage: 9 });
  await pass(1300);
  takesOver();
  stores({ ...start, damage: 6 });
  await pass(8000);
  expect([play.state.damage, waiting]).toEqual([6, null]);
  answer = async () => undefined;
  play.update({ ...play.state, damage: play.state.damage + 1 });
  await pass(3000);
  takesOver();
  await pass(3000);
  expect([play.state.damage, (server.state as CharacterPlayState).damage, waiting]).toEqual([7, 7, null]);
});

it('hears of it, too, when the signal was missed with the answer', async () => {
  answer = lost();
  play.update({ ...play.state, damage: 9 });
  await pass(1300);
  const signal = server.signal;
  server.signal = () => undefined;
  takesOver();
  stores({ ...start, damage: 6 });
  server.signal = signal;
  await pass(8000);
  expect([play.state.damage, waiting]).toEqual([6, null]);
});

it('loads nothing more for a change that was answered at once', async () => {
  play.update({ ...play.state, damage: 9 });
  await pass(3000);
  expect([server.loads, waiting]).toEqual([0, 'device']);
  takesOver();
  await pass(3000);
  expect([server.loads, play.state.damage, waiting]).toEqual([1, 9, null]);
});
