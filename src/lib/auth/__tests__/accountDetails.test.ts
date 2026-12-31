/** What a page and the history take from the sign-in service's answer about an account */
import { expect, it } from 'vitest';
import type { UserIdentity } from '@supabase/supabase-js';
import { connectedProvider } from '../newProvider';
import { pendingAddressOf } from '../pendingAddress';

const now = Date.parse('2026-12-30T12:00:00Z');

it('knows a new address only as long as its links count', () => {
  const user = { new_email: 'new@example.test', email_change_sent_at: '2026-12-29T13:00:00Z' };
  expect(pendingAddressOf(user, now)).toBe('new@example.test');
  expect(pendingAddressOf({ ...user, email_change_sent_at: '2026-12-29T11:00:00Z' }, now)).toBeNull();
  expect(pendingAddressOf({ new_email: user.new_email }, now)).toBeNull();
  expect(pendingAddressOf({ email_change_sent_at: user.email_change_sent_at }, now)).toBeNull();
});

const identity = (provider: string, made: string, used = made) => ({ provider, created_at: made, last_sign_in_at: used }) as UserIdentity;
const at = (identities: UserIdentity[], created_at = '2026-01-01T00:00:00Z') => connectedProvider({ created_at, identities }, now);

it('notes a provider when it is connected to an account that was there before', () => {
  const mail = identity('email', '2026-01-01T00:00:00Z');
  expect(at([mail, identity('github', '2026-12-30T11:59:58.100Z', '2026-12-30T11:59:58.090Z')])).toBe(true);
  // The next sign-in with it, also right after
  expect(at([mail, identity('github', '2026-12-30T11:59:00Z', '2026-12-30T11:59:58Z')])).toBe(false);
  expect(at([mail, identity('github', '2026-12-29T11:59:58Z')])).toBe(false);
  // The account was made with it
  expect(at([identity('github', '2026-12-30T11:59:58Z')], '2026-12-30T11:59:58Z')).toBe(false);
  expect(at([mail])).toBe(false);
});
