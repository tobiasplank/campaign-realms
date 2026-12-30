/**
 * The last step of setting up an authenticator app: sends its first code.
 * Loaded by MfaSettingsTab.astro when it is sent, because the settings stand
 * in every page and hardly anyone sets up an app there.
 */
import { readAnswer } from '../../lib/api/client';
import { apiFetch } from '../../lib/api/request';
import { readCodeField, refuseCode } from '../../lib/ui/codeField';

const FIELD = 'mfa-verification-code';

/** Whether the app counts now, with the new recovery codes, or why it doesn't */
export async function verifyApp(factorId: string, texts: Record<string, string>): Promise<{ on: true; recoveryCodes?: string[] } | { on: false; problem: string }> {
  const { code } = readCodeField(FIELD);
  if (code.length !== 6) {
    refuseCode(FIELD);
    return { on: false, problem: texts.mfaCodeFormatError };
  }
  const response = await apiFetch('/api/auth/mfa/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ factorId, code }),
  });
  const data = await readAnswer(response);
  if (response.ok && data.flag('success')) return { on: true, recoveryCodes: data.texts('recoveryCodes') };
  if (response.status === 400) refuseCode(FIELD);
  return { on: false, problem: data.text('error') ?? texts.mfaInvalidCode };
}
