/** Page script of the new password (pages/settings/password.astro), with the code of the app or of the mail */
import { readAnswer } from '../../lib/api/client';
import { apiFetch } from '../../lib/api/request';
import { hideAlert, showAlert } from '../../lib/ui/alert';
import { setButtonBusy } from '../../lib/ui/button';
import { readCodeField, refuseCode, setCodeShape } from '../../lib/ui/codeField';
import { answerPassword, typedPassword } from '../../lib/ui/newPasswordForm';
import { parseMessages } from '../../lib/ui/pageMessages';
import { wayBack } from '../../lib/ui/settingsWays';
import { queueToast } from '../../lib/ui/toast';

const CODE = 'password-code';
const ALERT = 'password-alert';

async function changePassword(form: HTMLFormElement, texts: Record<string, string>, onSaved: () => void): Promise<void> {
  const codeField = document.getElementById(`${CODE}-field`);
  const codeInput = document.getElementById(CODE) as HTMLInputElement | null;
  const currentPassword = (document.getElementById('password-current') as HTMLInputElement | null)?.value ?? '';
  // Both passed their rules before this runs
  const { password: newPassword, confirm: confirmNewPassword } = typedPassword(form);
  if (newPassword === currentPassword) return void answerPassword(form, texts.same ?? '', true);

  const needsCode = codeField !== null && !codeField.hidden;
  const totpCode = needsCode ? readCodeField(CODE).code : '';
  if (needsCode && !totpCode) {
    showAlert(ALERT, texts.codeMissing ?? '', 'warning');
    return codeInput?.focus();
  }

  const response = await apiFetch('/api/user/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword, newPassword, confirmNewPassword, totpCode }) });
  const answer = await readAnswer(response);
  if (response.ok && answer.flag('success')) {
    queueToast(answer.text('message') ?? texts.saved ?? '');
    return onSaved();
  }
  const problem = answer.text('error') ?? texts.failed ?? '';
  if (answer.flag('aboutPassword')) return void answerPassword(form, problem, answer.flag('wasUsed'));
  showAlert(ALERT, problem, 'warning');
  if (!answer.flag('requiresMfa') || !codeField) return;
  // The app may have been set up or taken off elsewhere since the page was opened
  const byMail = answer.text('factor') === 'mail';
  if (byMail || readCodeField(CODE).shape === 'mail') setCodeShape(CODE, byMail ? 'mail' : 'app');
  codeField.hidden = false;
  if (codeInput) codeInput.required = true;
  if (totpCode) refuseCode(CODE);
  else codeInput?.focus();
}

export function setupPasswordForm(): void {
  const form = document.getElementById('password-form');
  if (!(form instanceof HTMLFormElement)) return;
  const texts = parseMessages(form.dataset.messages) ?? {};
  const search = new URLSearchParams(window.location.search);
  form.querySelector('[data-way-back]')?.setAttribute('href', wayBack(search, '/settings/sign-in'));
  const button = document.getElementById('password-submit') as HTMLButtonElement | null;

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    hideAlert(ALERT);
    setButtonBusy(button, true);
    let leaving = false;
    changePassword(form, texts, () => {
      leaving = true;
      window.location.assign(wayBack(search, '/settings/sign-in', 'password'));
    })
      .catch((err: unknown) => {
        console.error('[password] The request failed:', err instanceof Error ? err.name : 'unknown');
        showAlert(ALERT, texts.networkError ?? '', 'danger');
      })
      .finally(() => {
        if (!leaving) setButtonBusy(button, false);
      });
  });
}
