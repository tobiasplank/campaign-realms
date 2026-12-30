/**
 * Before the vault gets a new password or new words, the account shows its
 * second factor: without a code from the last minutes the page goes to the
 * code page, which comes back to `back` (api/auth/mfa/fresh.ts). Browser only.
 */
import { ACCOUNT_HEADER } from './accountGuard';
import { readAnswer } from '../api/client';
import { apiFetch } from '../api/request';
import { ServerMessageError } from '../ui/serverMessage';

/** Whether the way is free; false while the page leaves. Throws when no code could be asked for */
export async function askFreshCode(userId: string, back: string): Promise<boolean> {
  const response = await apiFetch('/api/auth/mfa/fresh', { method: 'POST', headers: { [ACCOUNT_HEADER]: userId } });
  if (response.ok) return true;
  const answer = await readAnswer(response);
  if (answer.text('code') !== 'mfaRequired') throw new ServerMessageError(answer.text('error') ?? '', response.status);
  goForCode(back);
  return false;
}

export const goForCode = (back: string): void => window.location.assign(`/login/mfa?redirect=${encodeURIComponent(back)}`);
