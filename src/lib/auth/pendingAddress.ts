/**
 * The new mail address of an account while its two links wait to be opened;
 * after a day they no longer count (`otp_expiry` in supabase/config.toml), and
 * neither does the change. Server only.
 */
import type { User } from '@supabase/supabase-js';

const LINKS_COUNT_MS = 24 * 60 * 60 * 1000;

export function pendingAddressOf({ new_email, email_change_sent_at }: Pick<User, 'new_email' | 'email_change_sent_at'>, now: number): string | null {
  const sent = Date.parse(email_change_sent_at ?? '');
  return new_email && now - sent < LINKS_COUNT_MS ? new_email : null;
}
