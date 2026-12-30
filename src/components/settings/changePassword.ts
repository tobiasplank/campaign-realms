/**
 * Sends a new password from the settings, with the code of the app or of the
 * mail when one is asked for. Loaded by PasswordSettingsTab.astro when it is
 * sent, because the settings stand in every page.
 */
import { readAnswer } from '../../lib/api/client';
import { apiFetch } from '../../lib/api/request';
import { hideAlert, showAlert } from '../../lib/ui/alert';
import { readCodeField, refuseCode, setCodeShape } from '../../lib/ui/codeField';
import { answerPassword, emptyPassword, typedPassword } from '../../lib/ui/newPasswordForm';
import { showToast } from '../../lib/ui/toast';

const CODE = 'settings-pass-mfa';

export async function changePassword(form: HTMLFormElement, texts: Record<string, string>): Promise<void> {
  const alertBox = form.querySelector<HTMLElement>('#password-alert');
  const codeInput = form.querySelector<HTMLInputElement>(`#${CODE}`);
  const codeArea = form.querySelector<HTMLElement>('#password-mfa-field');
  const refuse = (message: string) => showAlert(alertBox, message, 'danger');
  hideAlert(alertBox);

  const currentPassword = form.querySelector<HTMLInputElement>('#settings-pass-current')?.value ?? '';
  // Both passed their rules before this runs
  const { password: newPassword, confirm: confirmNewPassword } = typedPassword(form);
  if (newPassword === currentPassword) return void answerPassword(form, texts.passwordSameError, true);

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
    emptyPassword(form);
    // A mailed code counts once; the next change asks for its own
    if (readCodeField(CODE).shape !== 'mail') return;
    codeArea?.classList.add('hidden');
    if (codeInput) codeInput.required = false;
    return;
  }

  if (data.flag('aboutPassword')) return void answerPassword(form, data.text('error') ?? texts.passwordErrorMessage, data.flag('wasUsed'));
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
