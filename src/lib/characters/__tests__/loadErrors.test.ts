/**
 * Failed reads of characters and fights are errors, never "there is none",
 * and nothing is written after one.
 */
import type { APIContext, APIRoute } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as campaignCharacters } from '../../../pages/api/campaigns/[id]/characters';
import { GET as fights } from '../../../pages/api/campaigns/[id]/encounters';
import { GET as approvals } from '../../../pages/api/characters/[id]/approvals';
import { PUT as saveSection } from '../../../pages/api/characters/[id]/sections/[section]';
import { GET as ownCharacters } from '../../../pages/api/characters';

const ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const db = vi.hoisted(() => ({ failing: '', writes: [] as string[] }));

vi.mock('../../crypto/characterSections', async (original) => ({
  ...(await original<typeof import('../../crypto/characterSections')>()),
  parseSectionEnvelope: (value: unknown) => value,
}));
vi.mock('../wire', async (original) => ({
  ...(await original<typeof import('../wire')>()),
  isWrappedKey: () => true,
  base64ToBytea: () => '\\\\x00',
  envelopeToSectionColumns: () => ({}),
}));
vi.mock('../../supabase', () => {
  const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
  const character = { id, public_id: 'abcdefghjk', owner_id: 'member', status: 'complete', key_version: 1, campaign_id: id, rekey_required: false, ruleset: 'srd-5.2.1', updated_at: '2026-12-26T00:00:00Z', reserve_campaign_id: null, handover_from: null };
  const rows: Record<string, unknown[]> = {
    campaigns: [{ owner_id: 'member', deputy_owner_id: null }],
    campaign_members: [{ user_id: 'member', role: 'dm' }],
    characters: [character],
  };
  const query = (name: string) => {
    const answer = (one: boolean) => {
      if (db.failing === name) return { data: null, error: { code: '57014' } };
      const found = rows[name] ?? [];
      return { data: one ? (found[0] ?? null) : found, error: null };
    };
    const write = (kind: string) => () => {
      db.writes.push(`${kind} ${name}`);
      return chain;
    };
    const chain: Record<string, unknown> = { insert: write('insert'), update: write('update'), delete: write('delete') };
    for (const step of ['select', 'eq', 'in', 'gte', 'gt', 'order', 'limit']) chain[step] = () => chain;
    chain.maybeSingle = async () => answer(true);
    chain.then = (done: (value: unknown) => unknown) => Promise.resolve(answer(false)).then(done);
    return chain;
  };
  const client = { auth: { getUser: async () => ({ data: { user: { id: 'member' } } }) }, from: query, rpc: async () => ({ data: [], error: null }) };
  return { createSupabaseServerClient: () => client, createSupabaseServiceClient: () => client };
});

async function call(route: APIRoute, search = '', init?: RequestInit) {
  const url = new URL(`https://realm.example/api${search}`);
  const response = await route({ locals: { locale: 'en' }, params: { id: ID, section: 'sheet' }, url, request: new Request(url, init) } as unknown as APIContext);
  return { status: response.status, body: await response.json() };
}

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  db.failing = '';
  db.writes = [];
  log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('loading characters', () => {
  const reads: [string, APIRoute, string, string[]][] = [
    ['the own ones', ownCharacters, '', ['characters', 'character_sections', 'character_key_grants']],
    ['those of a campaign', campaignCharacters, '', ['campaigns', 'campaign_members', 'characters', 'character_sections', 'character_key_grants', 'character_approvals', 'profiles']],
    ['the players', campaignCharacters, '?players=1', ['characters', 'character_sections', 'profiles']],
    ['one for the review', campaignCharacters, '?character=abcdefghjk', ['characters', 'character_sections']],
    ['the approvals', approvals, '', ['character_approvals']],
    ['the fight', fights, '', ['campaign_encounters', 'campaign_members', 'characters']],
  ];

  it.each(reads)('answers %s when everything was read', async (_name, route, search) => {
    const { status, body } = await call(route, search);
    expect([status, body.success]).toEqual([200, true]);
    expect(log).not.toHaveBeenCalled();
  });

  it.each(reads.flatMap(([name, route, search, tables]) => tables.map((table) => [name, table, route, search] as const)))('is an error for %s when %s can’t be read', async (_name, table, route, search) => {
    db.failing = table;
    const { status, body } = await call(route, search);
    expect([status, body.success]).toEqual([500, false]);
    expect(log).toHaveBeenCalled();
  });
});

describe('the first save of a section', () => {
  const save = () => call(saveSection, '', { method: 'PUT', body: JSON.stringify({ envelope: { revision: 1, keyVersion: 1 }, wrappedKey: 'AAAA' }) });

  it('stores the key and the section', async () => {
    expect((await save()).status).toBe(200);
    expect(db.writes).toEqual(['delete character_key_grants', 'insert character_key_grants', 'insert character_sections']);
  });

  it('writes nothing when it can’t tell whether the section is there', async () => {
    db.failing = 'character_sections';
    expect((await save()).status).toBe(500);
    expect(db.writes).toEqual([]);
  });
});
