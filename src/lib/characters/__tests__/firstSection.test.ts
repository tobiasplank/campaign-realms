/**
 * The first revision of a section reaches the database together with its key,
 * in one call (supabase/migrations/20261226150000_first_section_save.sql);
 * scripts/db-first-save.sh shows what two devices at once get.
 */
import type { APIContext, APIRoute } from 'astro';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as npc } from '../../../pages/api/campaigns/[id]/npcs/[npcId]';
import { PUT as section } from '../../../pages/api/characters/[id]/sections/[section]';
import { HYBRID_SIGNATURE_BYTES } from '../../crypto/signing';
import { base64ToBytea } from '../wire';

const ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const db = vi.hoisted(() => ({ error: null as { code: string; details?: string } | null, deadlocks: 0, limited: 0, status: 'draft', calls: [] as [string, Record<string, unknown>][], writes: [] as string[] }));

vi.mock('../../supabase', () => {
  const answer = (data: unknown) => {
    const error = db.deadlocks > 0 ? { code: '40P01' } : db.limited > 0 ? { code: 'PT429', message: 'rate_limited' } : db.error;
    db.deadlocks -= 1;
    db.limited -= 1;
    return { data: error ? null : data, error };
  };
  const query = (name: string) => {
    const chain: Record<string, unknown> = {};
    for (const step of ['select', 'eq', 'gt', 'order', 'limit']) chain[step] = () => chain;
    for (const kind of ['insert', 'update', 'delete']) {
      chain[kind] = () => {
        db.writes.push(`${kind} ${name}`);
        return chain;
      };
    }
    // A section saved again answers its new revision
    chain.then = (done: (answer: unknown) => unknown) => Promise.resolve(answer([{ revision: 2 }])).then(done);
    chain.maybeSingle = async () => ({ data: name === 'characters' ? { id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', status: db.status, key_version: 1, campaign_id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b' } : null, error: null });
    return chain;
  };
  const rpc = async (name: string, args: Record<string, unknown>) => {
    db.calls.push([name, args]);
    return answer(null);
  };
  return { createSupabaseServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'member' } } }) }, from: query, rpc }) };
});

const bytes = (length: number, fill = 0) => Buffer.alloc(length, fill).toString('base64');
const envelope = { v: 1, iv: bytes(12, 1), ct: bytes(1024, 2), sig: bytes(HYBRID_SIGNATURE_BYTES, 3), keyVersion: 1, revision: 1 };
const wrapped = bytes(1181, 4);
const stored = { p_character_id: ID, p_section: 'sheet', p_key_version: 1, p_iv: base64ToBytea(envelope.iv), p_ciphertext: base64ToBytea(envelope.ct), p_signature: base64ToBytea(envelope.sig), p_wrapped_key: base64ToBytea(wrapped) };

async function call(route: APIRoute, method: string, body: object) {
  const url = new URL('https://realm.example/api');
  const response = await route({ locals: { locale: 'en' }, params: { id: ID, npcId: ID, section: 'sheet' }, url, request: new Request(url, { method, body: JSON.stringify(body) }) } as unknown as APIContext);
  return { status: response.status, body: await response.json() };
}
const own = () => call(section, 'PUT', { envelope, wrappedKey: wrapped });
const ofNpc = () => call(npc, 'POST', { action: 'section', section: 'sheet', envelope, dmWrappedKey: wrapped, dmKeyVersion: 2 });

beforeEach(() => Object.assign(db, { error: null, deadlocks: 0, limited: 0, status: 'draft', calls: [], writes: [] }));

describe('the first revision of a section', () => {
  it('goes with its key in one call, for player characters and NPCs', async () => {
    expect((await own()).body).toEqual({ success: true, revision: 1, logId: null });
    expect((await ofNpc()).body).toEqual({ success: true, revision: 1 });
    expect(db.calls).toEqual([
      ['create_character_section', stored],
      ['create_character_section', { ...stored, p_campaign_key_version: 2 }],
    ]);
    expect(db.writes).toEqual([]);
  });

  it.each([{ code: '40001', details: 'revision_conflict' }, { code: '23505' }])('is a conflict when another device was first (%o)', async (error) => {
    db.error = error;
    expect([(await own()).status, (await ofNpc()).status]).toEqual([409, 409]);
  });

  it('comes with a key in any case', async () => {
    expect((await call(section, 'PUT', { envelope })).status).toBe(400);
    expect((await call(npc, 'POST', { action: 'section', section: 'sheet', envelope, dmWrappedKey: wrapped })).status).toBe(400);
    expect(db.calls).toEqual([]);
  });
});

it('a page that still holds a draft never saves over the finished character', async () => {
  const next = { envelope: { ...envelope, revision: 2 } };
  expect((await call(section, 'PUT', { ...next, draft: true })).status).toBe(200);
  db.status = 'complete';
  expect((await call(section, 'PUT', next)).status).toBe(200);
  expect(db.writes).toHaveLength(2);
  expect((await call(section, 'PUT', { ...next, draft: true })).status).toBe(409);
  expect((await call(section, 'PUT', { ...next, draft: false })).status).toBe(400);
  expect(db.writes).toHaveLength(2);
});

it('the grants of an NPC are replaced in one call', async () => {
  const grants = [
    { section: 'card', recipientKind: 'campaign', campaignKeyVersion: 3, wrappedKey: wrapped },
    { section: 'card', recipientKind: 'controller', wrappedKey: wrapped },
  ];
  expect((await call(npc, 'POST', { action: 'grants', grants })).status).toBe(200);
  expect(db.calls).toEqual([['replace_npc_grants', { p_character_id: ID, p_grants: [grants[0], { ...grants[1], campaignKeyVersion: null }] }]]);
  expect(db.writes).toEqual([]);
  expect((await call(npc, 'POST', { action: 'grants', grants: [{ ...grants[0], campaignKeyVersion: undefined }] })).status).toBe(400);
});

it('a section of an NPC gets a new key and all its grants in one call', async () => {
  const next = { ...envelope, revision: 5 };
  const grants = [{ section: 'card', recipientKind: 'campaign_gm', campaignKeyVersion: 3, wrappedKey: wrapped }];
  const reseal = (body: object) => call(npc, 'POST', { action: 'reseal', section: 'card', envelope: next, grants, ...body });
  expect((await reseal({})).body).toEqual({ success: true, revision: 5 });
  const { p_wrapped_key: _alone, ...sealed } = stored;
  expect(db.calls).toEqual([['reseal_npc_section', { ...sealed, p_section: 'card', p_revision: 5, p_grants: grants }]]);
  expect(db.writes).toEqual([]);
  expect((await reseal({ grants: [] })).status).toBe(400);
  db.error = { code: '40001', details: 'revision_conflict' };
  expect((await reseal({})).status).toBe(409);
});

describe('two writes that waited for each other', () => {
  const later = { ...envelope, revision: 2 };
  const grants = [{ section: 'card', recipientKind: 'campaign', campaignKeyVersion: 3, wrappedKey: wrapped }];
  it.each([
    ['the first revision', own],
    ['a later revision', () => call(section, 'PUT', { envelope: later })],
    ['the first revision of an NPC', ofNpc],
    ['a later revision of an NPC', () => call(npc, 'POST', { action: 'section', section: 'sheet', envelope: later })],
    ['the grants of an NPC', () => call(npc, 'POST', { action: 'grants', grants })],
    ['a new key of an NPC', () => call(npc, 'POST', { action: 'reseal', section: 'card', envelope: later, grants })],
  ])('%s is saved with the second try, and there is no third', async (_what, save) => {
    db.deadlocks = 1;
    expect((await save()).status).toBe(200);
    expect(db.calls.length + db.writes.length).toBe(2);
    Object.assign(db, { deadlocks: 2, calls: [], writes: [] });
    expect((await save()).status).toBe(500);
    expect(db.calls.length + db.writes.length).toBe(2);
  });
});

describe('the last save of a page that closes', () => {
  const later = (more: object = {}) => call(npc, 'POST', { action: 'section', section: 'sheet', envelope: { ...envelope, revision: 2 }, ...more });

  it('waits out the second between two saves, once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const settle = async (answer: ReturnType<typeof later>) => {
      await vi.advanceTimersByTimeAsync(1000);
      return (await answer).status;
    };
    db.limited = 1;
    expect(await settle(later({ leaving: true }))).toBe(200);
    expect(db.writes).toHaveLength(2);
    db.limited = 2;
    expect(await settle(later({ leaving: true }))).toBe(429);
    // A page that stays tries again by itself
    db.limited = 1;
    expect((await later()).status).toBe(429);
    vi.useRealTimers();
  });

  it('says so with true or not at all', async () => {
    for (const leaving of [false, 1, 'yes']) expect((await later({ leaving })).status).toBe(400);
  });
});
