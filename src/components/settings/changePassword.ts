/**
 * Sends a new password from the settings, with the code of the app or of the
 * mail when one is asked for. Loaded by PasswordSettingsTab.astro when it is
 * sent, because the settings stand in every page.
 */
import { readAnswer } from '../../lib/api/client';
import { apiFetch } from '../../lib/api/request';
import { hideAlert, showAlert } from '../../lib/ui/alert';
import { readCodeField, refuseCode, setCodeShape } from '../../lib/ui/codeField';
import { showToast } from '../../lib/ui/toast';

const CODE = 'settings-pass-mfa';

export async function changePassword(form: HTMLFormElement, texts: Record<string, string>): Promise<void> {
  const alertBox = form.querySelector<HTMLElement>('#password-alert');
  const codeInput = form.querySelector<HTMLInputElement>(`#${CODE}`);
  const codeArea = form.querySelector<HTMLElement>('#password-mfa-field');
  const refuse = (message: string) => showAlert(alertBox, message, 'danger');
  const typed = (id: string) => form.querySelector<HTMLInputElement>(`#settings-pass-${id}`)?.value ?? '';
  hideAlert(alertBox);

  const currentPassword = typed('current');
  const newPassword = typed('new');
  const confirmNewPassword = typed('confirm');
  if (newPassword.length < 12) return refuse(texts.passwordLengthError);
  if (newPassword !== confirmNewPassword) return refuse(texts.passwordMismatchError);
  if (newPassword === currentPassword) return refuse(texts.passwordSameError);

  const needsCode = codeArea !== null && !codeArea.classList.contains('hidden');
  const totpCode = needsCode ? readCodeField(CODE).code : '';
  if (needsCode && !totpCode) {
    refuse(texts.mfaCodeRequiredError);
    codeInput?.focus();
    return;
  }

  const response = await apiFetch('/api/user/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword, confirmNewPassword, totpCode }),
  });
  const data = await readAnswer(response);
  if (response.ok && data.flag('success')) {
    showToast(data.text('message') ?? texts.passwordSuccessMessage);
    form.reset();
    // A mailed code counts once; the next change asks for its own
    if (readCodeField(CODE).shape !== 'mail') return;
    codeArea?.classList.add('hidden');
    if (codeInput) codeInput.required = false;
    return;
  }

  refuse(data.text('error') ?? texts.passwordErrorMessage);
  if (!data.flag('requiresMfa')) return;
  // The app may have been set up or taken off elsewhere since the page was opened
  const byMail = data.text('factor') === 'mail';
  if (byMail || readCodeField(CODE).shape === 'mail') setCodeShape(CODE, byMail ? 'mail' : 'app');
  codeArea?.classList.remove('hidden');
  if (codeInput) codeInput.required = true;
  if (totpCode) refuseCode(CODE);
  else codeInput?.focus();
}
