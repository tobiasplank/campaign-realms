/** The stream tells its reader that the membership or the role is gone, also when the signal got lost (src/pages/api/events.ts) */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeSignal } from '../signal';

const CAMPAIGN = '01a2aa57-8822-71e2-9d4f-a23a1256e19f';
const USER = '01a2aa57-8822-71e2-9d4f-a23a1256e1aa';
const OTHER = '01a2aa57-8822-71e2-9d4f-a23a1256e1bb';

/** What the database holds; `down`: it does not answer */
const db = { signedInUntil: 0, readable: true, member: 'dm' as string | null, down: false, asked: [] as string[], signedOut: [] as unknown[], signIn: null as null | { status: number } };
const client = (name: string) => ({
  auth: { getUser: async () => (db.signIn ? { data: { user: null }, error: db.signIn } : { data: { user: { id: USER } }, error: null }), getSession: async () => ({ data: { session: { expires_at: 9e9, access_token: `h.${Buffer.from(JSON.stringify({ exp: db.signedInUntil / 1000 })).toString('base64url')}.s` } } }), signOut: async (how?: unknown) => (db.signedOut.push(how), { error: null }) },
  from: (table: string) => {
    db.asked.push(name);
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => {
        if (db.down) return { data: null, error: { code: 'down' } };
        if (table === 'campaigns') return { data: db.readable ? { id: CAMPAIGN, owner_id: OTHER } : null, error: null };
        return { data: db.member ? { role: db.member } : null, error: null };
      },
    };
    return query;
  },
});
vi.mock('../../supabase', () => ({ dropSessionCookies: () => undefined, createSupabaseServerClient: () => client('page'), createSupabaseServiceClient: () => client('service') }));
const topics = new Map<string, (signal: ChangeSignal) => void>();
const gaps = new Map<string, (over: boolean) => void>();
const held = { now: 0, whileListening: 0, meanwhile: () => undefined as void };
vi.mock('../hub', () => ({
  realtimeAvailable: () => true,
  holdTopics: async (names: string[]) => {
    held.now += names.length;
    held.meanwhile();
    return () => void (held.now = 0);
  },
  listen: (topic: string, listener: (signal: ChangeSignal) => void, onGap: (over: boolean) => void) => {
    held.whileListening = held.now;
    topics.set(topic, listener);
    gaps.set(topic, onGap);
    return () => void topics.delete(topic);
  },
}));

const { closeStreamsOf, lastOn } = await import('../openStreams');
const { GET } = await import('../../../pages/api/events');
const { POST: signOut } = await import('../../../pages/api/auth/logout');

let close = new AbortController();
async function open() {
  const context = { url: new URL(`http://localhost/api/events?campaign=${CAMPAIGN}`), request: { signal: close.signal } } as unknown as APIContext;
  const response = (await GET(context)) as Response;
  const said: string[] = [];
  let ended = false;
  if (response.ok) {
    const reader = response.body!.getReader();
    const read = async (): Promise<void> => {
      const { done, value } = await reader.read();
      if (done) return void (ended = true);
      const [, event, data] = /^event: (role|revoked|resync)\ndata: (.*)\n\n$/.exec(new TextDecoder().decode(value)) ?? [];
      if (event) said.push(`${event} ${data}`);
      return read();
    };
    void read().catch(() => (ended = true));
  }
  await vi.advanceTimersByTimeAsync(0);
  return { response, said, ended: () => ended };
}
const signal = (op: ChangeSignal['op'], campaign = CAMPAIGN) => {
  topics.get(`user:${USER}`)?.({ table: 'campaign_members', op, campaign });
  return vi.advanceTimersByTimeAsync(0);
};
const REVOKED = `revoked {"campaign":"${CAMPAIGN}"}`;

beforeEach(() => {
  vi.useFakeTimers();
  close = new AbortController();
  Object.assign(db, { signedInUntil: Date.now() + 3_600_000, readable: true, member: 'dm', down: false, asked: [], signedOut: [], signIn: null });
});
afterEach(() => {
  close.abort();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the campaign stream and its reader', () => {
  it('says the role first, then every other one', async () => {
    const { said } = await open();
    await signal('UPDATE');
    db.member = 'player';
    await signal('UPDATE', OTHER);
    expect(said).toEqual(['role {"role":"dm"}']);
    await signal('UPDATE');
    expect(said).toEqual(['role {"role":"dm"}', 'role {"role":"player"}']);
  });

  it('ends for someone who is no member any more', async () => {
    const { said } = await open();
    db.member = null;
    await signal('DELETE');
    expect(said).toEqual(['role {"role":"dm"}', REVOKED]);
    expect(topics.has(`campaign:${CAMPAIGN}`)).toBe(false);
  });

  it('hears its topics before it opens, and says when signals got lost on the way', async () => {
    const { said } = await open();
    expect(held).toMatchObject({ now: 0, whileListening: 2 });
    // Both topics at once, told once and not by all streams in the same moment
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    gaps.forEach((gap) => gap(true));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(said).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(said).toEqual(['role {"role":"dm"}', 'resync {}']);
  });

  it('makes its reader online in the campaign, only while it is open', async () => {
    await open();
    await vi.advanceTimersByTimeAsync(10_000);
    expect([...lastOn(CAMPAIGN)]).toEqual([[USER, Date.now()]]);
    const end = Date.now();
    close.abort();
    await vi.advanceTimersByTimeAsync(10_000);
    expect([...lastOn(CAMPAIGN)]).toEqual([[USER, end]]);
  });

  it('spreads the rounds of a long gap further, and tells its end soon', async () => {
    const { said } = await open();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    gaps.forEach((gap) => gap(false));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(said).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(said).toHaveLength(2);
    gaps.forEach((gap) => gap(false));
    gaps.forEach((gap) => gap(true));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(said).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(said).toHaveLength(3);
  });

  it('opens for nobody who signed out or was removed while it waited for its topics', async () => {
    held.meanwhile = () => void (db.readable = false);
    expect((await open()).response.status).toBe(403);
    db.readable = true;
    // The answer who is signed in is kept for the whole request
    held.meanwhile = () => void closeStreamsOf(USER);
    expect((await open()).response.status).toBe(503);
    held.meanwhile = () => undefined;
    expect([held.now, topics.has(`campaign:${CAMPAIGN}`), closeStreamsOf(USER)]).toEqual([0, false, 0]);
    expect((await open()).response.status).toBe(200);
  });

  it('takes no answer of the sign-in service for a sign-out', async () => {
    db.signIn = { status: 503 };
    expect((await open()).response.status).toBe(503);
    db.signIn = { status: 401 };
    expect((await open()).response.status).toBe(401);
  });

  it('notices it by itself when no signal came', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const { said } = await open();
    await vi.advanceTimersByTimeAsync(30_000);
    db.member = null;
    await vi.advanceTimersByTimeAsync(240_000);
    expect(said).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(said).toEqual(['role {"role":"dm"}', REVOKED]);
  });

  it('takes no answer of the database for an end: the browser asks again', async () => {
    const { said, ended } = await open();
    db.down = true;
    await signal('DELETE');
    expect([said.length, ended()]).toEqual([1, true]);
    vi.spyOn(console, 'error').mockReturnValue();
    const refused = (await open()).response;
    expect([refused.status, refused.headers.has('X-Realm-No-Member')]).toEqual([503, false]);
  });

  it('names the reason when it refuses someone who is no member', async () => {
    db.readable = false;
    const { response } = await open();
    expect([response.status, response.headers.has('X-Realm-No-Member')]).toEqual([403, true]);
  });

  it("asks with the page's sign-in only before it opens: that one runs out", async () => {
    await open();
    db.asked = [];
    await signal('UPDATE');
    await vi.advanceTimersByTimeAsync(600_000);
    expect(new Set(db.asked)).toEqual(new Set(['service']));
  });

  it('ends when the sign-in it was opened with runs out, so the browser asks with a new one', async () => {
    const { ended } = await open();
    await vi.advanceTimersByTimeAsync(3_550_000);
    expect(ended()).toBe(false);
    await vi.advanceTimersByTimeAsync(80_000);
    expect(ended()).toBe(true);
  });

  it('ends when its account signs out, another account keeps its own', async () => {
    const { ended } = await open();
    const leave = (id: string) => signOut({ cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }, locals: { supabase: client('page'), user: { id } }, request: new Request('http://localhost/', { method: 'POST' }), redirect: () => new Response(null, { status: 302 }) } as unknown as APIContext);
    await leave(OTHER);
    await vi.advanceTimersByTimeAsync(0);
    expect(ended()).toBe(false);
    await leave(USER);
    await vi.advanceTimersByTimeAsync(0);
    expect(ended()).toBe(true);
    // Only on this device
    expect(db.signedOut).toEqual([{ scope: 'local' }, { scope: 'local' }]);
  });
});
