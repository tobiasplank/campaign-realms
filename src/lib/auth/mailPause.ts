/**
 * The switch for days on which no mail gets out (`mail_code_pauses`): until it
 * ends, at the latest after 24 hours, accounts without an app sign in with the
 * password alone. Only platform admins with a fresh code of their app turn it
 * (api/admin/mail-codes.ts), or the operator on the server
 * (scripts/pause-mail-codes.sh). Server only.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { errorCode } from '../api/errors';

/** When the running pause ends; null when there is none, and also when nobody can say */
export async function mailCodesPausedUntil(service: SupabaseClient<Database> | null): Promise<string | null> {
  if (!service) return null;
  const { data, error } = await service.from('mail_code_pauses').select('ends_at').is('ended_at', null).gt('ends_at', new Date().toISOString()).maybeSingle();
  if (error) console.error('[auth] Reading the pause of the mail codes failed:', errorCode(error));
  return data?.ends_at ?? null;
}
