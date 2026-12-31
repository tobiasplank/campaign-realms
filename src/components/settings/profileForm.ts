/** Page script of ProfileForm.astro */
import { goForCode } from '../../lib/auth/askFreshCode';
import { readAnswer } from '../../lib/api/client';
import { apiFetch } from '../../lib/api/request';
import { hideAlert, showAlert } from '../../lib/ui/alert';
import { setButtonBusy } from '../../lib/ui/button';
import { setFieldError } from '../../lib/ui/fieldError';
import { parseMessages } from '../../lib/ui/pageMessages';
import { thisAddress } from '../../lib/ui/settingsWays';
import { showToast } from '../../lib/ui/toast';

/** The field a refusal of api/user/profile.ts stands below; the others concern the whole form */
const FIELD_OF: Readonly<Record<string, string>> = {
  usernameLength: 'username',
  usernameCharacters: 'username',
  usernameTaken: 'username',
  displayNameLength: 'display-name',
  emailInvalid: 'email',
  emailTaken: 'email',
  passwordRequired: 'password',
  passwordInvalid: 'password',
  tooManyPasswords: 'password',
};

export function setupProfileForm(): void {
  const form = document.getElementById('profile-form');
  const pending = document.getElementById('profile-pending');
  if (!(form instanceof HTMLFormElement) || !pending) return;
  const texts = parseMessages(form.dataset.messages) ?? {};
  const field = (name: string) => document.getElementById(`profile-${name}`) as HTMLInputElement | null;
  const typed = (name: string) => field(name)?.value.trim() ?? '';
  const known = typed('email').toLowerCase();
  const newAddress = () => typed('email').toLowerCase() !== known;

  const passwordField = document.getElementById('profile-password-field');
  const askPassword = () => {
    if (passwordField) passwordField.hidden = !newAddress();
  };
  field('email')?.addEventListener('input', askPassword);
  // What the browser kept from before the page was loaded again
  askPassword();

  const address = pending.querySelector('[data-new-address]');
  const againField = document.getElementById('profile-again-field');
  const back = document.getElementById('profile-back');

  /** The refusal's code; null when it was saved, undefined when the page leaves for a code */
  async function send(body: Record<string, string>): Promise<string | null | undefined> {
    const response = await apiFetch('/api/user/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const answer = await readAnswer(response);
    if (response.ok && answer.flag('success')) return null;
    const code = answer.text('error') ?? 'failed';
    if (code !== 'mfaRequired') return code;
    goForCode(thisAddress());
    return undefined;
  }

  async function run(button: HTMLElement | null, alert: string, work: () => Promise<void>): Promise<void> {
    if (!(button instanceof HTMLButtonElement)) return;
    hideAlert(alert);
    setButtonBusy(button, true);
    try {
      await work();
    } catch (err) {
      console.error('[settings] Saving the profile failed:', err instanceof Error ? err.name : 'unknown');
      showAlert(alert, texts.networkError ?? '', 'danger');
    }
    setButtonBusy(button, false);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void run(document.getElementById('profile-submit'), 'profile-alert', async () => {
      const changes = newAddress();
      const refusal = await send({ username: typed('username'), displayName: typed('display-name'), email: typed('email').toLowerCase(), ...(changes ? { currentPassword: field('password')?.value ?? '' } : {}) });
      if (refusal === undefined) return;
      if (refusal !== null) {
        const below = FIELD_OF[refusal];
        const text = texts[refusal] ?? texts.failed ?? '';
        if (below) setFieldError(`profile-${below}`, text);
        else showAlert('profile-alert', text, 'warning');
        return;
      }
      if (!changes) return showToast(texts.saved ?? '');
      if (address) address.textContent = typed('email');
      // The password was typed just now
      if (againField) againField.hidden = true;
      if (back) back.hidden = false;
      form.hidden = true;
      pending.hidden = false;
      pending.querySelector<HTMLElement>('h3')?.focus();
    });
  });

  document.getElementById('profile-other')?.addEventListener('click', () => {
    form.hidden = false;
    if (back) back.hidden = true;
    // Saving is the form's button again
    document.getElementById('profile-again')?.classList.replace('realm-btn--primary', 'realm-btn--ghost');
    const email = field('email');
    email?.focus();
    email?.select();
  });

  document.getElementById('profile-again')?.addEventListener('click', (event) => {
    void run(event.currentTarget as HTMLElement, 'profile-pending-alert', async () => {
      const asked = againField?.hidden === false;
      const refusal = await send({ email: address?.textContent?.trim().toLowerCase() ?? '', currentPassword: field(asked ? 'again-password' : 'password')?.value ?? '' });
      if (refusal === null) showToast(texts.sent ?? '');
      else if (refusal && asked && FIELD_OF[refusal] === 'password') setFieldError('profile-again-password', texts[refusal] ?? '');
      else if (refusal) showAlert('profile-pending-alert', texts[refusal] ?? texts.failed ?? '', 'warning');
    });
  });
}
