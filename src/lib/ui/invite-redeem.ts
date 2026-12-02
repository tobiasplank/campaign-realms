/**
 * Wires a form that redeems a campaign invite through /api/invites/redeem.
 * The form carries its i18n error strings in data-i18n and the code in an
 * input named "code". On success the browser opens the campaign.
 */
import { hideAlert, showAlert } from './alert';
import { setButtonBusy } from './button';

export function setupInviteRedeemForm(form: HTMLFormElement | null, alertId: string): void {
  if (!form) return;
  const errors: Record<string, string> = JSON.parse(form.dataset.i18n || '{}');
  const alertBox = document.getElementById(alertId);
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(alertBox);
    setButtonBusy(submit, true);

    const code = new FormData(form).get('code')?.toString() ?? '';
    try {
      const res = await fetch('/api/invites/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (res.ok && data.success && typeof data.redirect === 'string') {
        window.location.href = data.redirect;
        return;
      }
      showAlert(alertBox, errors[data.error] ?? errors.invite_unknown, 'danger');
    } catch {
      showAlert(alertBox, errors.invite_unknown, 'danger');
    }
    setButtonBusy(submit, false);
  });
}
