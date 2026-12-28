/**
 * Using a recovery code on the server: it is claimed first, and given back
 * when what it was for did not happen. Used by the sign-in, the password
 * reset with the recovery seed and the password change in the settings.
 */
import { randomInt } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { errorCode } from '../api/errors';
import { updateProfileAsServer } from '../auth/profileFlags';
import { hashRecoveryCode } from './recoveryCodes';

type ServiceClient = SupabaseClient<Database>;

export interface CodeClaim {
  state: 'claimed' | 'refused' | 'unanswered';
  /** Makes the code usable again; only what this claim used up */
  giveBack: () => Promise<void>;
}

/** Uses the code up in one step, so the same code never counts twice */
export async function claimRecoveryCode(service: ServiceClient, userId: string, code: string): Promise<CodeClaim> {
  const codeHash = await hashRecoveryCode(code);
  // The database keeps microseconds; random ones tell this claim from another at the same moment
  const usedAt = new Date().toISOString().replace('Z', `${String(randomInt(1000)).padStart(3, '0')}Z`);
  const giveBack = async (): Promise<void> => {
    const { error } = await service.from('user_recovery_codes').update({ is_used: false, used_at: null }).eq('user_id', userId).eq('code_hash', codeHash).eq('used_at', usedAt);
    if (error) console.error('[auth] Giving the recovery code back failed:', errorCode(error));
  };
  const { data, error } = await service
    .from('user_recovery_codes')
    .update({ is_used: true, used_at: usedAt })
    .eq('user_id', userId)
    .eq('code_hash', codeHash)
    .eq('is_used', false)
    .select('id');
  if (error) {
    console.error('[auth] Claiming the recovery code failed:', errorCode(error));
    // The claim may have worked and only its answer been lost
    await giveBack();
    return { state: 'unanswered', giveBack };
  }
  return { state: data.length > 0 ? 'claimed' : 'refused', giveBack };
}

/**
 * Takes the second factor off an account; true when it is certainly gone. The
 * profile's flag goes off unless the factor is certainly still there: the
 * gate asks the factors themselves, so an unclear answer opens nothing.
 */
export async function removeFactors(service: ServiceClient, userId: string): Promise<boolean> {
  const verifiedLeft = async (): Promise<boolean | null> => {
    const { data, error } = await service.auth.admin.mfa.listFactors({ userId });
    if (error) console.error('[auth] Listing the factors failed:', errorCode(error));
    return error ? null : data.factors.some((factor) => factor.status === 'verified');
  };
  const { data, error } = await service.auth.admin.mfa.listFactors({ userId });
  if (error) {
    console.error('[auth] Listing the factors failed:', errorCode(error));
    return false;
  }
  let failed = false;
  for (const factor of data.factors) {
    const { error: deleteError } = await service.auth.admin.mfa.deleteFactor({ id: factor.id, userId });
    if (!deleteError) continue;
    failed = true;
    console.error('[auth] Removing a factor failed:', errorCode(deleteError));
  }
  // Only the answer may be missing, so the list decides
  const left = failed ? await verifiedLeft() : false;
  if (left === true) return false;
  if (!(await updateProfileAsServer(service, userId, { mfa_enabled: false }))) await updateProfileAsServer(service, userId, { mfa_enabled: false });
  const { error: metadataError } = await service.auth.admin.updateUserById(userId, { user_metadata: { mfa_enabled: false } });
  // Only shown in the settings
  if (metadataError) console.error('[auth] Saving the account metadata failed:', errorCode(metadataError));
  return left === false;
}
