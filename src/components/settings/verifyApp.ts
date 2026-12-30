/**
 * The last step of setting up an authenticator app: sends its first code.
 * Loaded by MfaSettingsTab.astro when it is sent, because the settings stand
 * in every page and hardly anyone sets up an app there.
 */
import { sendFirstAppCode } from '../../lib/auth/connectApp';
import { readCodeField, refuseCode } from '../../lib/ui/codeField';

const FIELD = 'mfa-verification-code';

/** Whether the app counts now, with the new recovery codes, or why it doesn't */
export async function verifyApp(factorId: string, texts: Record<string, string>): Promise<{ on: true; recoveryCodes?: string[] } | { on: false; problem: string }> {
  const { code } = readCodeField(FIELD);
  if (code.length !== 6) {
    refuseCode(FIELD);
    return { on: false, problem: texts.mfaCodeFormatError };
  }
  const answer = await sendFirstAppCode(factorId, code);
  if (answer.on) return answer;
  if (answer.wrongCode) refuseCode(FIELD);
  return { on: false, problem: answer.problem ?? texts.mfaInvalidCode };
}
