/** The relays of planning and drawing together: who gets in, what they pass on, and that they don't mix. */
import type { APIContext, APIRoute } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as drawing from '../../../pages/api/campaigns/[id]/map-drawing-live';
import * as planning from '../../../pages/api/campaigns/[id]/planning-live';

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const [CAMPAIGN, DRAWING, OTHER] = [id(1), id(2), id(3)];

const world = vi.hoisted(() => ({
  user: '',
  role: 'dm' as string | null,
  drawings: [] as { id: string; campaign_id: string }[],
  listeners: new Map<string, (payload: unknown) => void>(),
  gaps: new Map<string, (over: boolean) => void>(),
  sent: vi.fn(),
  /** The database answers with an error, not at all, or a second later with what it held when it was asked */
  down: false as boolean | 'silent' | 'late',
  asked: 0,
}));

vi.mock('../hub', () => ({
  realtimeAvailable: () => true,
  sendLive: world.sent,
  listenLive: (topic: string, listener: (payload: unknown) => void) => {
    world.listeners.set(topic, listener);
    return () => world.listeners.delete(topic);
  },
  listen: (topic: string, listener: (payload: unknown) => void, onGap: (over: boolean) => void) => {
    world.listeners.set(topic, listener);
    world.gaps.set(topic, onGap);
    return () => world.listeners.delete(topic);
  },
}));
vi.mock('../../supabase', () => {
  const token = `h.${Buffer.from(JSON.stringify({ exp: 9e9 })).toString('base64url')}.s`;
  const client = () => ({
    auth: { getUser: async () => ({ data: { user: { id: world.user } } }), getSession: async () => ({ data: { session: { access_token: token } } }) },
    from: (table: string) => {
      const asked: Record<string, unknown> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          asked[column] = value;
          return query;
        },
        maybeSingle: async () => {
          if (table === 'campaign_map_drawings') return { data: world.drawings.find((row) => row.id === asked.id && row.campaign_id === asked.campaign_id) ?? null, error: null };
          if (table === 'campaign_members') world.asked += 1;
          if (world.down === 'silent') return new Promise(() => undefined);
          // As Supabase does: no exception, and no row either
          const held = world.role ? { role: world.role } : null;
          if (world.down === 'late') await new Promise((done) => setTimeout(done, 1_000));
          else if (world.down) return { data: null, error: { code: 'down' } };
          if (table === 'campaigns') return { data: { owner_id: '00000000-0000-4000-8000-00000000ffff' }, error: null };
          return { data: held, error: null };
        },
      };
      return query;
    },
  });
  return { createSupabaseServerClient: client, createSupabaseServiceClient: client };
});

const packet = { entry: DRAWING, type: 'update', session: '0123456789abcdef', v: 1, iv: 'AAAAAAAAAAAAAAAA', data: 'AAAA' };

function ask(route: APIRoute, entry: string | null, body?: unknown): Promise<Response> {
  const abort = new AbortController();
  const url = new URL(`https://realm.test/api/campaigns/${CAMPAIGN}/x${entry === null ? '' : `?entry=${entry}`}`);
  const request = new Request(url, body === undefined ? { signal: abort.signal } : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  return Promise.resolve(route({ url, request, params: { id: CAMPAIGN }, locals: { locale: 'en' } } as unknown as APIContext));
}

let users = 100;
beforeEach(() => {
  // Roles of senders are remembered for a moment, so everybody is somebody new
  world.user = id((users += 1));
  world.role = 'dm';
  world.drawings = [{ id: DRAWING, campaign_id: CAMPAIGN }];
  world.listeners.clear();
  world.down = false;
  world.sent.mockReset();
});

/** The change of a membership the database tells the account about */
const tell = (signal: object = {}) => world.listeners.get(`user:${world.user}`)?.({ table: 'campaign_members', op: 'UPDATE', campaign: CAMPAIGN, ...signal });

/** An open stream, and whether it has ended */
async function open(route: APIRoute) {
  const response = await ask(route, DRAWING);
  const reader = response.body!.getReader();
  const stream = { ended: false };
  const read = async (): Promise<void> => ((await reader.read()).done ? void (stream.ended = true) : read());
  void read();
  return stream;
}

describe('relay of a live channel', () => {
  it('lets only DM roles listen and send', async () => {
    for (const role of ['player', 'guest', null]) {
      world.user = id((users += 1));
      world.role = role;
      for (const { GET, POST } of [drawing, planning]) {
        expect([403, 404]).toContain((await ask(GET, DRAWING)).status);
        expect([403, 404]).toContain((await ask(POST, null, packet)).status);
      }
    }
    expect(world.listeners.size).toBe(0);
    expect(world.sent).not.toHaveBeenCalled();
  });

  it('adds the sender itself and refuses broken packets', async () => {
    expect((await ask(drawing.POST, null, { ...packet, from: OTHER })).status).toBe(200);
    expect(world.sent).toHaveBeenCalledExactlyOnceWith(`map-drawing:${CAMPAIGN}`, { ...packet, from: world.user });
    expect((await ask(drawing.POST, null, { ...packet, type: 'other' })).status).toBe(400);
    expect((await ask(planning.POST, null, packet)).status).toBe(200);
    expect(world.sent).toHaveBeenLastCalledWith(`planning:${CAMPAIGN}`, { ...packet, from: world.user });
  });

  it('passes on only the packets of the document that was asked for', async () => {
    const response = await ask(drawing.GET, DRAWING.toUpperCase());
    expect(response.headers.get('Content-Type')).toContain('text/event-stream');
    expect([...world.listeners.keys()]).toEqual([`map-drawing:${CAMPAIGN}`, `user:${world.user}`]);
    const push = world.listeners.get(`map-drawing:${CAMPAIGN}`);
    push?.({ ...packet, entry: OTHER, from: OTHER });
    push?.(packet);
    push?.({ ...packet, from: OTHER });
    const reader = response.body!.getReader();
    const chunks: string[] = [];
    for (let read = 0; read < 3; read += 1) chunks.push(new TextDecoder().decode((await reader.read()).value));
    expect(chunks).toEqual(['retry: 3000\n\nevent: beat\ndata: {}\n\n', 'event: ready\ndata: {}\n\n', `event: live\ndata: ${JSON.stringify({ ...packet, from: OTHER })}\n\n`]);
    await reader.cancel();
    expect(world.listeners.size).toBe(0);
  });

  it('opens no channel for a drawing that is not in this campaign', async () => {
    world.drawings = [{ id: DRAWING, campaign_id: OTHER }];
    expect((await ask(drawing.GET, DRAWING)).status).toBe(404);
    expect((await ask(drawing.GET, null)).status).toBe(400);
    expect(world.listeners.size).toBe(0);
  });

  it('stops passing on packets of one person who sends too many', async () => {
    for (let sent = 0; sent < 900; sent += 1) await ask(drawing.POST, null, packet);
    expect((await ask(drawing.POST, null, packet)).status).toBe(429);
    // The planning counts for itself
    expect((await ask(planning.POST, null, packet)).status).toBe(200);
  });

  it('counts how much one person sends through both relays together', async () => {
    const large = { ...packet, data: 'A'.repeat(600_000) };
    for (let sent = 0; sent < 20; sent += 1) for (const { POST } of [drawing, planning]) expect((await ask(POST, null, large)).status).toBe(200);
    for (const { POST } of [drawing, planning]) expect((await ask(POST, null, large)).status).toBe(429);
  });
});

describe.each([
  ['drawing', drawing],
  ['planning', planning],
])('the role of an open stream: %s', (_, { GET, POST }) => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
  const post = async () => (await ask(POST, null, packet)).status;

  it.each(['player', null])('ends it at once for somebody who is now %s', async (role) => {
    const stream = await open(GET);
    // Remembered as a DM role by now
    expect(await post()).toBe(200);
    tell();
    await pass();
    expect(stream.ended).toBe(false);

    world.role = role;
    tell({ campaign: OTHER });
    tell({ table: 'notifications' });
    await pass();
    expect(stream.ended).toBe(false);
    tell();
    await pass();
    expect([stream.ended, world.listeners.size]).toEqual([true, 0]);
    expect(await post()).toBe(403);
  });

  it('notices when the role went while the stream was opening', async () => {
    const stream = await open(GET);
    // Its signal came before anybody listened
    world.role = 'player';
    await pass(1_000);
    expect(stream.ended).toBe(true);
  });

  it('asks for it when signals got lost', async () => {
    const stream = await open(GET);
    await pass(2_000);
    world.role = 'player';
    world.gaps.get(`user:${world.user}`)?.(true);
    await pass();
    expect(stream.ended).toBe(true);
  });

  it('notices with a heartbeat when the signal got lost', async () => {
    const stream = await open(GET);
    await pass(2_000);
    world.role = 'player';
    await pass(23_000);
    expect(stream.ended).toBe(true);
  });

  it('answers 503 while the role is not known, and does not remember that', async () => {
    world.down = true;
    expect([(await ask(GET, DRAWING)).status, await post()]).toEqual([503, 503]);
    expect(world.listeners.size).toBe(0);
    world.down = false;
    expect([(await ask(GET, DRAWING)).status, await post()]).toEqual([200, 200]);
  });

  it('keeps it when the database fails for a moment', async () => {
    const stream = await open(GET);
    expect(await post()).toBe(200);
    world.down = true;
    tell();
    await pass();
    // What was known before the change doesn't count any more
    expect([stream.ended, await post()]).toEqual([false, 503]);
    world.down = false;
    await pass(1_500);
    expect([stream.ended, await post()]).toEqual([false, 200]);
    // The minute starts anew next time
    await pass(58_000);
    expect(stream.ended).toBe(false);
  });

  it('asks again soon after a change it could not look up', async () => {
    const stream = await open(GET);
    world.down = true;
    world.role = 'player';
    tell();
    await pass(1_000);
    world.down = false;
    expect(stream.ended).toBe(false);
    await pass(500);
    expect(stream.ended).toBe(true);
  });

  it.each([true, 'silent'] as const)('ends it after a minute without an answer (%s)', async (down) => {
    const stream = await open(GET);
    world.down = down;
    world.asked = 0;
    tell();
    await pass(59_000);
    expect(stream.ended).toBe(false);
    // Less and less often, and not with every heartbeat as well
    expect(world.asked).toBeLessThanOrEqual(6);
    await pass(1_000);
    expect([stream.ended, world.listeners.size, vi.getTimerCount()]).toEqual([true, 0, 1]);
  });

  it('does not take an answer from before a change for the new role', async () => {
    const stream = await open(GET);
    world.down = 'late';
    tell();
    await pass();
    // Taken away while that question is on its way, and the next one fails
    world.down = true;
    world.role = 'player';
    tell();
    await pass(1_000);
    expect([stream.ended, await post()]).toEqual([false, 503]);
    world.down = false;
    await pass(500);
    expect([stream.ended, await post()]).toEqual([true, 403]);
  });
});
