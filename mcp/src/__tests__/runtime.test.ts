import { afterEach, describe, expect, it, vi } from 'vitest';
import { CancelledError, runCancellable } from '../cancel';
import { APP_ONLY, CookieJar, installRuntime, MemoryStorage, mayRequest, resolveTarget } from '../runtime';

const ID = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const OTHER = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';
const at = (path: string) => new URL(path, 'http://localhost:4321');

describe('MCP runtime (plan MCP server, M1)', () => {
  const original = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = original;
  });

  it('lets reads and the assistant\'s own writes pass (D6)', () => {
    expect(mayRequest('GET', at(`/api/campaigns/${ID}/inventory`))).toBe(true);
    expect(mayRequest('post', at('/api/auth/login'))).toBe(true);
    expect(mayRequest('POST', at('/api/auth/mfa/challenge'))).toBe(true);
    expect(mayRequest('PUT', at(`/api/campaigns/${ID}/content/${OTHER}`), JSON.stringify({ kind: 'plan_entry', visibility: 'gm' }))).toBe(true);
    expect(mayRequest('PUT', at(`/api/campaigns/${ID}/journal?x=1`))).toBe(true);
    expect(mayRequest('POST', at(`/api/campaigns/${ID}/planning-live`))).toBe(true);
    expect(mayRequest('POST', at('/api/characters'), '{}')).toBe(true);
    expect(mayRequest('PUT', at(`/api/characters/${OTHER}/sections/story`))).toBe(true);
  });

  it('creates characters only as own drafts, never in a campaign reserve', () => {
    expect(mayRequest('POST', at('/api/characters'), '{}')).toBe(true);
    expect(mayRequest('POST', at('/api/characters'), JSON.stringify({ reserveCampaignId: ID }))).toBe(false);
    expect(mayRequest('POST', at('/api/characters'))).toBe(false);
    expect(mayRequest('POST', at('/api/characters'), 'not json')).toBe(false);
  });

  it('writes for a character only a proposal, one DM entry, play state values and the XP notice', () => {
    const post = (path: string, body: unknown) => mayRequest('POST', at(path), JSON.stringify(body));
    expect(mayRequest('PUT', at(`/api/campaigns/${ID}/proposals`), '{}')).toBe(true);
    expect(mayRequest('POST', at(`/api/campaigns/${ID}/proposals`), '{}')).toBe(false);
    // Only taking back a revision that waits; removing drafts and answers stays in the app
    expect(mayRequest('DELETE', at(`/api/campaigns/${ID}/proposals`))).toBe(false);
    expect(mayRequest('DELETE', at(`/api/campaigns/${ID}/proposals?character=${OTHER}`))).toBe(false);
    expect(mayRequest('DELETE', at(`/api/campaigns/${ID}/proposals?character=${OTHER}&revision=0`))).toBe(false);
    expect(mayRequest('DELETE', at(`/api/campaigns/${ID}/proposals?character=${OTHER}&revision=3`))).toBe(true);
    const inventory = `/api/campaigns/${ID}/inventory`;
    expect(post(inventory, { distributionId: null, entries: [{}] })).toBe(true);
    for (const body of [{ distributionId: OTHER, entries: [{}] }, { distributionId: null, entries: [{}, {}] }, { distributionId: null, entries: [{}], undo: OTHER }, { exchange: {} }, { decideShop: {} }, { trade: {} }]) expect(post(inventory, body)).toBe(false);
    const play = `/api/characters/${OTHER}/play-requests`;
    expect(post(play, { kind: 'change' })).toBe(true);
    expect(post(play, { kind: 'roll' })).toBe(false);
    expect(mayRequest('DELETE', at(play), '{}')).toBe(false);
    const notify = `/api/campaigns/${ID}/advancement-notify`;
    expect(post(notify, { kind: 'xp_awarded' })).toBe(true);
    expect(post(notify, { kind: 'level_granted' })).toBe(false);
    const sessions = `/api/campaigns/${ID}/sessions`;
    expect(post(sessions, { action: 'backfill' })).toBe(true);
    for (const action of ['start', 'end', 'folder', 'delete']) expect(post(sessions, { action })).toBe(false);
    expect(mayRequest('DELETE', at(sessions), '{}')).toBe(false);
  });

  it('makes NPCs with their first stat block, never changes, reveals or hands them out', () => {
    const post = (path: string, body: unknown) => mayRequest('POST', at(path), JSON.stringify(body));
    const npcs = `/api/campaigns/${ID}/npcs`;
    const npc = `${npcs}/${OTHER}`;
    const section = { action: 'section', section: 'card', envelope: { revision: 1 }, dmWrappedKey: 'key' };
    expect(post(npcs, {})).toBe(true);
    for (const body of [{ revealed: true }, null, []]) expect(post(npcs, body)).toBe(false);
    expect(mayRequest('POST', at(npcs))).toBe(false);
    for (const body of [section, { action: 'status', status: 'complete' }, { action: 'combat', combat: 'statblock' }]) expect(post(npc, body)).toBe(true);
    for (const body of [
      { ...section, envelope: { revision: 2 } },
      { ...section, dmWrappedKey: undefined },
      { action: 'status', status: 'draft' },
      { action: 'combat', combat: 'none' },
      { action: 'combat', combat: 'build' },
      ...['reveal', 'controller', 'grants', 'reseal', 'delete'].map((action) => ({ action })),
      {},
      null,
    ]) expect(post(npc, body), JSON.stringify(body)).toBe(false);
    for (const method of ['DELETE', 'PUT', 'PATCH']) expect(mayRequest(method, at(npc), '{}')).toBe(false);
  });

  it('refuses every write that stays in the app (D6)', () => {
    const appOnly: [string, string][] = [
      ['DELETE', `/api/campaigns/${ID}/content/${OTHER}`],
      ['DELETE', `/api/campaigns/${ID}/journal`],
      ['POST', `/api/campaigns/${ID}/quest-status`],
      ['POST', `/api/campaigns/${ID}/inventory`],
      ['POST', `/api/campaigns/${ID}/trades`],
      ['POST', `/api/campaigns/${ID}/invites`],
      ['POST', `/api/campaigns/${ID}/roster`],
      ['POST', `/api/campaigns/${ID}/assistant`],
      ['POST', `/api/campaigns/${ID}/keys`],
      ['POST', `/api/campaigns/${ID}/sessions`],
      ['POST', `/api/campaigns/${ID}/encounters`],
      ['PATCH', `/api/campaigns/${ID}/settings`],
      ['POST', `/api/characters/${OTHER}/approve`],
      ['POST', `/api/characters/${OTHER}/handover`],
      ['POST', `/api/characters/${OTHER}/reserve`],
      ['PATCH', `/api/characters/${OTHER}`],
      ['DELETE', `/api/characters/${OTHER}`],
      ['POST', '/api/campaigns/create'],
      ['POST', '/api/invites/redeem'],
      ['POST', '/api/user/password'],
      ['POST', '/api/admin/users/ban'],
      ['PUT', `/api/campaigns/${ID}/content/not-an-id`],
      ['PUT', `/api/characters/${OTHER}/sections/../approve`],
    ];
    for (const [method, path] of appOnly) expect(mayRequest(method, at(path)), `${method} ${path}`).toBe(false);
  });

  it('stores campaign content only of the assistant\'s kinds', () => {
    const put = (body: unknown) => mayRequest('PUT', at(`/api/campaigns/${ID}/content/${OTHER}`), body);
    for (const kind of ['world', 'world_ties', 'journal', 'plan_folder', 'plan_entry', 'quest', 'quest_secret', 'quest_veil', 'text_fragment', 'wiki', 'calendar', 'encounter', 'shop', 'shop_secret', 'item', 'spell', 'creature', 'background', 'feat', 'species', 'class', 'subclass', 'language', 'advancements']) expect(put(JSON.stringify({ kind })), kind).toBe(true);
    for (const kind of ['ruleset', 'commoner', 'party', 'item_conditions', 'world_secret', 'quest_settings']) expect(put(JSON.stringify({ kind })), kind).toBe(false);
    expect(put(undefined)).toBe(false);
    expect(put('not json')).toBe(false);
    expect(put(JSON.stringify({ kind: 1 }))).toBe(false);
    expect(put(new Blob(['{"kind":"world"}']))).toBe(false);
  });

  it('stores the goods of a shop, never an order or papers with them', () => {
    const post = (body: unknown) => mayRequest('POST', at(`/api/campaigns/${ID}/shop-rows`), JSON.stringify(body));
    const rows = [{ id: OTHER, kind: 'shop' }, { id: ID, kind: 'shop_secret' }];
    expect(post({ rows })).toBe(true);
    expect(post({ rows: rows.slice(1) })).toBe(true);
    for (const more of [{ order: { distributionId: ID, decision: 'applied' } }, { entry: {} }, { papers: [] }]) expect(post({ rows, ...more })).toBe(false);
    for (const wrong of [{ rows: [] }, { rows: [{ id: ID, kind: 'quest' }] }, { rows: [...rows, { id: ID, kind: 'document' }] }, { rows: [null] }, { rows: 'x' }, {}, null]) expect(post(wrong)).toBe(false);
    expect(mayRequest('POST', at(`/api/campaigns/${ID}/shop-papers`), JSON.stringify({ rows }))).toBe(false);
    expect(mayRequest('POST', at(`/api/campaigns/${ID}/shop-event`), '{}')).toBe(false);
  });

  it('answers refused writes itself, without a request to the server', async () => {
    const native = vi.fn(async () => new Response('{}'));
    installRuntime(at('/'), native);
    const refused = await fetch(`/api/campaigns/${ID}/quest-status`, { method: 'POST', body: '{}' });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ success: false, error: APP_ONLY });
    expect(native).not.toHaveBeenCalled();
    await fetch(`/api/campaigns/${ID}/content/${OTHER}`, { method: 'PUT', body: JSON.stringify({ kind: 'journal' }) });
    await fetch(`/api/campaigns/${ID}/content/${OTHER}`, { method: 'PUT', body: JSON.stringify({ kind: 'ruleset' }) });
    await fetch(new Request(at(`/api/characters/${OTHER}`), { method: 'DELETE' }));
    expect(native).toHaveBeenCalledTimes(1);
  });

  it('sends no write of a cancelled call, but still reads', async () => {
    const native = vi.fn(async () => new Response('{}'));
    installRuntime(at('/'), native);
    const controller = new AbortController();
    const write = () => fetch(`/api/campaigns/${ID}/journal`, { method: 'PUT', body: '{}' });
    await runCancellable(controller.signal, async () => {
      await write();
      controller.abort();
      await expect(write()).rejects.toThrow(CancelledError);
      await fetch(`/api/campaigns/${ID}/journal`);
    });
    expect(native).toHaveBeenCalledTimes(2);
    // Another call goes on
    await write();
    expect(native).toHaveBeenCalledTimes(3);
  });

  it('keeps, replaces and deletes cookies from Set-Cookie headers', () => {
    const jar = new CookieJar();
    const headers = new Headers();
    headers.append('set-cookie', 'sb-auth=abc; Path=/; HttpOnly');
    headers.append('set-cookie', 'preferred_locale=de; Path=/');
    jar.take(headers);
    expect(jar.header()).toBe('sb-auth=abc; preferred_locale=de');
    const next = new Headers();
    next.append('set-cookie', 'sb-auth=def; Path=/');
    next.append('set-cookie', 'preferred_locale=; Max-Age=0');
    jar.take(next);
    expect(jar.header()).toBe('sb-auth=def');
  });

  it('resolves relative paths against the server and refuses other origins', () => {
    const base = new URL('http://localhost:4321');
    expect(resolveTarget('/api/campaigns', base).href).toBe('http://localhost:4321/api/campaigns');
    expect(() => resolveTarget('https://example.org/api', base)).toThrow();
  });

  it('stores like the Web Storage interface', () => {
    const storage = new MemoryStorage();
    storage.setItem('a', '1');
    expect(storage.getItem('a')).toBe('1');
    expect(storage.key(0)).toBe('a');
    storage.removeItem('a');
    expect(storage.length).toBe(0);
  });

  it('names its version, and says where to get a new assistant when the server refuses it', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ success: false, code: 'client_outdated', error: 'Reload the page' }, { status: 412 }));
    installRuntime(new URL('https://realm.test'), send);
    const response = await fetch(`/api/campaigns/${ID}/journal`, { method: 'PUT', body: '{}' });
    expect(new Headers(send.mock.calls[0]?.[1]?.headers).get('X-Realm-Version')).toBe('0.0.0+test');
    expect(response.status).toBe(412);
    expect(await response.json()).toMatchObject({ code: 'client_outdated', error: expect.stringContaining('https://realm.test/assistant') });
  });
});
