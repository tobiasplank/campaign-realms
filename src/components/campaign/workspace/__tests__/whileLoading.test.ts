/** What a DM role asks or changes while a member's page loads is found, though no signal told the page of it */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeListener } from '../../../../lib/realtime/client';
import OwnRolls from '../OwnRolls';
import OwnValues from '../OwnValues';

const page = await vi.hoisted(async () => (await import('../../../play/__tests__/fakeReact')).fakePage());
const stream = vi.hoisted(() => ({ open: false, listeners: [] as RealtimeListener[] }));

vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
vi.mock('../../../../lib/play/requests', async (original) => ({ ...(await original<object>()), fetchPlayRequests: async (id: string) => (id === 'bram' ? [{ kind: 'roll' }] : []) }));
vi.mock('../../../base/Later', () => ({ later: () => () => null }));
vi.mock('../../../../lib/crypto/identity', () => ({ loadIdentityState: async () => ({ state: 'unlocked', identity: {} }) }));
vi.mock('../../../../lib/campaign/keys', () => ({ ensureCampaignKeys: async () => ({}) }));
vi.mock('../../../../lib/realtime/client', () => ({
  subscribeRealtime: (_campaign: string | null, listener: RealtimeListener) => {
    stream.listeners.push(listener);
    if (stream.open) listener.onOpen?.();
    return () => undefined;
  },
}));

const base = { lang: 'en', userId: 'u', campaignId: 'c', fights: false } as const;
/** Characters the page looks after, after a second in which nothing is announced */
async function looksAfter(show: () => unknown): Promise<unknown[]> {
  let shown: unknown[] = [];
  for (let i = 0; i < 25; i++) {
    page.render(() => {
      const element = show();
      shown = Array.isArray(element) ? element.map(({ key }: { key: unknown }) => key) : [];
    });
    if (i === 3 && !stream.open) for (const { onOpen } of stream.listeners) onOpen?.();
    await vi.advanceTimersByTimeAsync(100);
  }
  return shown;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, clearTimeout, setInterval, clearInterval });
  vi.spyOn(performance, 'now').mockReturnValue(400);
  stream.listeners = [];
});
afterEach(() => {
  page.reset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each([true, false])('a page whose stream is open before it listens: %s', (open) => {
  beforeEach(() => void (stream.open = open));

  it('asks the server for changed values once it listens', async () => {
    expect(await looksAfter(() => OwnValues({ ...base, characters: [{ id: 'bram', changes: false }] }))).toEqual(['bram']);
  });

  it('finds an asked roll', async () => {
    const characters = ['bram', 'runa'].map((id) => ({ id, publicId: id, rolls: false }));
    expect(await looksAfter(() => OwnRolls({ ...base, characters }))).toEqual(['bram']);
  });
});
