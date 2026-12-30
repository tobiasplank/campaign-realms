/**
 * What the two-factor tab of the settings does. Loaded by MfaSettingsTab.astro
 * once the tab is seen, because the settings stand in every page.
 */
import { apiFetch } from '../../lib/api/request';
import { hideAlert as hideAlertBox, showAlert as showAlertBox } from '../../lib/ui/alert';
import { showToast } from '../../lib/ui/toast';
import { readAnswer } from '../../lib/api/client';
import { setupRecoveryCodes } from './recoveryCodesDialog';
import { verifyApp } from './verifyApp';

/** Wires the switches and forms of the tab */
export function setupMfaSettings(container: HTMLElement) {
  const alertBox = container.querySelector('#mfa-alert');
  const badgeInactive = container.querySelector('#mfa-badge-inactive');
  const activeView = container.querySelector('#mfa-active-view');
  const inactiveView = container.querySelector('#mfa-inactive-view');
  const wizardView = container.querySelector('#mfa-wizard-view');

  const dialog = document.getElementById('mfa-recovery-codes-modal');
  const showCodes = dialog instanceof HTMLDialogElement ? setupRecoveryCodes(dialog) : null;

  function updateBadgeState(isActive: boolean) {
    if (isActive) {
      badgeInactive?.classList.add('hidden');
    } else {
      badgeInactive?.classList.remove('hidden');
    }
  }

  // Controls in inactive view
  const startEnrollBtn = container.querySelector('#mfa-start-enroll-btn') as HTMLButtonElement | null;

  // Controls in wizard view
  const qrImage = container.querySelector('#mfa-qr-image') as HTMLImageElement | null;
  const secretText = container.querySelector('#mfa-secret-text') as HTMLInputElement | null;
  const copySecretBtn = container.querySelector('#mfa-copy-secret-btn') as HTMLButtonElement | null;
  const verifyForm = container.querySelector('#mfa-verify-form') as HTMLFormElement | null;
  const cancelEnrollBtn = container.querySelector('#mfa-cancel-enroll-btn');
  const confirmVerifyBtn = container.querySelector('#mfa-confirm-verify-btn') as HTMLButtonElement | null;

  // Controls in active view (disable)
  const showDisableBtn = container.querySelector('#mfa-show-disable-btn');
  const disableForm = container.querySelector('#mfa-disable-form') as HTMLFormElement | null;
  const cancelDisableBtn = container.querySelector('#mfa-cancel-disable-btn');
  const confirmDisableBtn = container.querySelector('#mfa-confirm-disable-btn') as HTMLButtonElement | null;

  let currentFactorId = '';

  const msg: Record<string, string> = JSON.parse(container.dataset.i18n || '{}');
  const showAlert = (message: string, isError = true) =>
    showAlertBox(alertBox as HTMLElement | null, message, isError ? 'danger' : 'success');
  const hideAlert = () => hideAlertBox(alertBox as HTMLElement | null);

  /** A remembered device has to show a code of its own first; the code page comes back here */
  const goForCode = (code: string | undefined): boolean => {
    if (code !== 'mfaRequired') return false;
    window.location.href = `/login/mfa?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    return true;
  };

  // 1. Start MFA Enrollment
  startEnrollBtn?.addEventListener('click', async () => {
    hideAlert();
    const btnText = startEnrollBtn.querySelector('.btn-text');
    const btnLoading = startEnrollBtn.querySelector('.btn-loading');

    startEnrollBtn.disabled = true;
    btnText?.classList.add('hidden');
    btnLoading?.classList.remove('hidden');

    try {
      const res = await apiFetch('/api/auth/mfa/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const data = await readAnswer(res);
      const factorId = data.text('factorId');
      if (res.ok && data.flag('success') && factorId) {
        currentFactorId = factorId;
        if (qrImage) qrImage.src = data.text('qrCode') ?? '';
        // In groups of four, easier to type by hand
        if (secretText) secretText.value = data.text('secret')?.match(/.{1,4}/g)?.join(' ') ?? '';
        verifyForm?.reset();

        inactiveView?.classList.add('hidden');
        wizardView?.classList.remove('hidden');
      } else if (!goForCode(data.text('code'))) {
        showAlert(data.text('error') ?? msg.mfaEnrollError);
      }
    } catch (err) {
      console.error('[mfa] The request failed:', err);
      showAlert(msg.networkError);
    } finally {
      startEnrollBtn.disabled = false;
      btnText?.classList.remove('hidden');
      btnLoading?.classList.add('hidden');
    }
  });

  // 2. Copy Secret Key
  copySecretBtn?.addEventListener('click', async () => {
    if (!secretText?.value) return;
    try {
      // The spaces only help reading
      await navigator.clipboard.writeText(secretText.value.replaceAll(' ', ''));
      showToast(msg.copiedKey);
    } catch (err) {
      // Clipboard unavailable: the key is marked to copy by hand
      console.error('[mfa] Copying the key failed:', err);
      secretText.select();
      showToast(msg.copyFailed, 'warning');
    }
  });

  // 3. Cancel Enrollment (the unverified factor is replaced by the next enrollment)
  cancelEnrollBtn?.addEventListener('click', () => {
    wizardView?.classList.add('hidden');
    inactiveView?.classList.remove('hidden');
    hideAlert();
    currentFactorId = '';
  });

  // 4. Verify TOTP Code & Complete Setup
  verifyForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert();

    const btnText = confirmVerifyBtn?.querySelector('.btn-text');
    const btnLoading = confirmVerifyBtn?.querySelector('.btn-loading');

    if (confirmVerifyBtn) confirmVerifyBtn.disabled = true;
    btnText?.classList.add('hidden');
    btnLoading?.classList.remove('hidden');

    try {
        const answer = await verifyApp(currentFactorId, msg);
      if (answer.on) {
        // Switch to active view
        wizardView?.classList.add('hidden');
        inactiveView?.classList.add('hidden');
        activeView?.classList.remove('hidden');

        updateBadgeState(true);

        window.dispatchEvent(
          new CustomEvent('realm:mfa-status-changed', {
            detail: { mfaEnabled: true },
          })
        );

        // Show recovery codes dialog if recovery codes returned
        const { recoveryCodes } = answer;
        if (recoveryCodes && showCodes) {
          showCodes(recoveryCodes);
        } else {
          showAlert(msg.mfaEnabledMessage, false);
        }
      } else {
        showAlert(answer.problem);
      }
    } catch (err) {
      console.error('[mfa] The request failed:', err);
      showAlert(msg.networkError);
    } finally {
      if (confirmVerifyBtn) confirmVerifyBtn.disabled = false;
      btnText?.classList.remove('hidden');
      btnLoading?.classList.add('hidden');
    }
  });

  // 5. Disable 2FA Form Trigger
  showDisableBtn?.addEventListener('click', () => {
    disableForm?.classList.toggle('hidden');
  });

  cancelDisableBtn?.addEventListener('click', () => {
    disableForm?.classList.add('hidden');
  });

  // 6. Disable 2FA Submit
  disableForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert();

    const passInput = disableForm.querySelector('#mfa-disable-password') as HTMLInputElement | null;
    const password = passInput?.value || '';

    const btnText = confirmDisableBtn?.querySelector('.btn-text');
    const btnLoading = confirmDisableBtn?.querySelector('.btn-loading');

    if (confirmDisableBtn) confirmDisableBtn.disabled = true;
    btnText?.classList.add('hidden');
    btnLoading?.classList.remove('hidden');

    try {
      const res = await apiFetch('/api/auth/mfa/unenroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });

      const data = await readAnswer(res);
      if (res.ok && data.flag('success')) {
        disableForm.classList.add('hidden');
        activeView?.classList.add('hidden');
        inactiveView?.classList.remove('hidden');

        updateBadgeState(false);

        window.dispatchEvent(
          new CustomEvent('realm:mfa-status-changed', {
            detail: { mfaEnabled: false },
          })
        );

        showAlert(msg.mfaDisabledMessage, false);
      } else if (!goForCode(data.text('code'))) {
        showAlert(data.text('error') ?? msg.mfaDisableError);
      }
    } catch (err) {
      console.error('[mfa] The request failed:', err);
      showAlert(msg.networkError);
    } finally {
      if (confirmDisableBtn) confirmDisableBtn.disabled = false;
      btnText?.classList.remove('hidden');
      btnLoading?.classList.add('hidden');
    }
  });
}
