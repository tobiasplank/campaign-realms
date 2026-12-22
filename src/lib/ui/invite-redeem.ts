/**
 * Wires a form that redeems a campaign invite through /api/invites/redeem.
 * The form carries its i18n error strings in data-i18n and the code in an
 * input named "code". On success the browser opens the campaign.
 */
import { apiFetch } from '../api/request';
import { hideAlert, showAlert } from './alert';
import { setButtonBusy } from './button';
import { readAnswer } from '../api/client';
import { isObject } from '../validate';

/** The error texts the server rendered into the form (code to text) */
function parseErrorTexts(value: string | undefined): Map<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value || '{}');
  } catch {
    parsed = null;
  }
  return new Map(isObject(parsed) ? Object.entries(parsed).flatMap(([key, text]) => (typeof text === 'string' ? [[key, text] as const] : [])) : []);
}

export function setupInviteRedeemForm(form: HTMLFormElement | null, alertId: string): void {
  if (!form) return;
  const errors = parseErrorTexts(form.dataset.i18n);
  const alertBox = document.getElementById(alertId);
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(alertBox);
    setButtonBusy(submit, true);

    const code = new FormData(form).get('code')?.toString() ?? '';
    try {
      const res = await apiFetch('/api/invites/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await readAnswer(res);
      const redirect = data.text('redirect');
      if (res.ok && data.flag('success') && redirect) {
        window.location.href = redirect;
        return;
      }
      const errorCode = data.text('error');
      showAlert(alertBox, (errorCode && errors.get(errorCode)) || errors.get('invite_unknown') || '', 'danger');
    } catch {
      showAlert(alertBox, errors.get('invite_unknown') ?? '', 'danger');
    }
    setButtonBusy(submit, false);
  });
}
