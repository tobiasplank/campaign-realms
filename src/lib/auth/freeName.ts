/**
 * Whether a user name is taken when someone registers. A name counts as taken
 * once its account has confirmed the address: until then the same person may
 * just be trying again. Should two people want one name in that time, the
 * database gives the later one a free name close to it (handle_new_user).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/supabase.generated';
import { errorCode } from '../api/errors';
import { escapeLike } from '../validate';

type Client = SupabaseClient<Database>;

export async function isNameTaken(reader: Client, service: Client | null, username: string): Promise<boolean> {
  // Unique whatever the case (profiles_username_lower_idx), so wildcards are escaped
  const { data: holder, error } = await reader.from('profiles').select('id').ilike('username', escapeLike(username)).maybeSingle();
  if (error) console.warn('[auth] Checking a user name failed:', errorCode(error));
  if (!holder) return false;
  if (!service) return true;
  const { data, error: accountError } = await service.auth.admin.getUserById(holder.id);
  if (accountError) console.warn('[auth] Reading who holds a user name failed:', errorCode(accountError));
  return !data.user || Boolean(data.user.email_confirmed_at);
}
