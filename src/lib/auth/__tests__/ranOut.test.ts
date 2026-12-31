/** What the server still knows of a sign-in that went unused for too long. */
import { expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../../types/database.types';
import { hasFreshCode, noteRanOut, readConfirmation } from '../confirmedSessions';
import { isUnused } from '../staySignedIn';

const ID = '0190a000-0000-7000-8000-000000000001';
const token = `a.${Buffer.from(JSON.stringify({ session_id: ID })).toString('base64url')}.c`;

function serviceWith(row: Record<string, unknown>) {
  const chain = { eq: () => chain, is: () => Promise.resolve({ error: null }), maybeSingle: async () => ({ data: row, error: null }) };
  return { from: () => ({ update: (change: object) => (Object.assign(row, change), chain), select: () => chain }) } as unknown as SupabaseClient<Database>;
}

it('forgets where and when it was used, keeps that it ran out, and stays over', async () => {
  const now = new Date().toISOString();
  const row = { session_id: ID, user_id: 'me', method: 'mail', confirmed_at: now, stays: true, used_at: now, described: true, browser: 'Firefox', system: 'Linux', country: 'DE', ran_out_at: null };
  const service = serviceWith(row);
  expect(await hasFreshCode(service, 'me', token, 'mail')).toBe(true);
  await noteRanOut(service, ID);
  expect(row).toEqual({ session_id: ID, user_id: 'me', method: 'mail', confirmed_at: '1970-01-01T00:00:00.000Z', stays: false, used_at: null, described: true, browser: null, system: null, country: null, ran_out_at: expect.any(String) });
  const note = await readConfirmation(service, 'me', token);
  expect(note && isUnused(note.use)).toBe(true);
  expect(await hasFreshCode(service, 'me', token, 'mail')).toBe(false);
});
