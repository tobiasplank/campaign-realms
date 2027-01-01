/**
 * GET /api/user/closing: who can open the secret notes of an own campaign
 * (plan documentation/20261225_plan_account_deletion.md, section 8). The
 * warning before the deletion and the key for the heir depend on it.
 */
import type { APIContext } from 'astro';
import { describe, expect, it, vi } from 'vitest';
import { GET } from '../../../pages/api/user/closing';

vi.mock('../../supabase', () => {
  type Row = Record<string, unknown>;
  const person = (id: string) => ({ id, display_name: id, username: id, public_key_x25519: null, public_key_mlkem: null });
  const tables: Record<string, Row[]> = {
    campaigns: [{ id: 'campaign', public_id: 'c', title: 'Mill', owner_id: 'owner', deputy_owner_id: null, dm_key_version: 2, thumbnail_url: null, fallback_banner: 'forest' }],
    campaign_members: ['holds', 'broken', 'older'].map((id) => ({ campaign_id: 'campaign', user_id: id, role: 'dm' })),
    profiles: ['holds', 'broken', 'older'].map(person),
    campaign_keys: [
      { campaign_id: 'campaign', user_id: 'holds', key_kind: 'dm', key_version: 2, broken_at: null },
      { campaign_id: 'campaign', user_id: 'broken', key_kind: 'dm', key_version: 2, broken_at: '2027-01-01T00:00:00Z' },
      { campaign_id: 'campaign', user_id: 'older', key_kind: 'dm', key_version: 1, broken_at: null },
    ],
  };
  /** Filters as the database does, except `or`: nobody is suspended */
  const query = (rows: Row[]) => {
    const keep = (test: (row: Row) => boolean) => query(rows.filter(test));
    return {
      select: () => query(rows),
      order: () => query(rows),
      eq: (column: string, value: unknown) => keep((row) => row[column] === value),
      is: (column: string, value: unknown) => keep((row) => row[column] === value),
      in: (column: string, values: unknown[]) => keep((row) => values.includes(row[column])),
      or: () => query([]),
      range: () => Promise.resolve({ data: rows, error: null }),
      single: () => Promise.resolve({ data: { closing_kept_at: null }, error: null }),
      then: (done: (answer: { data: Row[]; error: null }) => unknown) => done({ data: rows, error: null }),
    };
  };
  const client = { auth: { getUser: async () => ({ data: { user: { id: 'owner', identities: [] } }, error: null }) }, from: (name: string) => query(tables[name]) };
  return { createSupabaseServerClient: () => client, createSupabaseServiceClient: () => client, createSupabaseAnonClient: () => null };
});

describe('the own campaigns before the deletion', () => {
  it('counts only a copy of the newest DM key that its holder can open', async () => {
    const response = await GET({ locals: { locale: 'en' } } as unknown as APIContext);
    const { campaigns } = await response.json();
    expect(response.status).toBe(200);
    expect(campaigns[0].others.map(({ id, readsSecrets }: { id: string; readsSecrets: boolean }) => [id, readsSecrets])).toEqual([
      ['holds', true],
      ['broken', false],
      ['older', false],
    ]);
  });
});
