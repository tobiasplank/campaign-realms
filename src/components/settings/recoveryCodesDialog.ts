/**
 * The dialog with new recovery codes (MfaRecoveryCodesModal.astro). Comes
 * with mfaSettings.ts, before there are codes: they are shown only once, so
 * nothing may still have to load then. A native dialog: focus moves in, the
 * page behind is inert, Escape closes it and focus returns.
 */
import { openModal as showOnTop } from '../../lib/ui/modal';
import { recoveryCodesText, saveRecoveryCodes } from '../../lib/auth/recoveryCodeText';
import { showToast } from '../../lib/ui/toast';

/** Wires the dialog; what it answers shows it with these codes */
export function setupRecoveryCodes(modal: HTMLDialogElement): (codes: string[]) => void {
  const strings: Record<string, string> = JSON.parse(modal.dataset.i18n || '{}');

  const grid = modal.querySelector('#recovery-codes-grid');
  const copyBtn = modal.querySelector('#copy-recovery-codes-btn');
  const downloadBtn = modal.querySelector('#download-recovery-codes-btn');
  const confirmBtn = modal.querySelector('#confirm-recovery-codes-btn');

  let currentCodes: string[] = [];

  function openModal(codes: string[]) {
    currentCodes = codes;
    if (grid) {
      // Built as nodes with textContent: never HTML from a string ([SEC-6])
      grid.replaceChildren(
        ...codes.map((code, index) => {
          const number = document.createElement('small');
          number.className = 'text-2xs font-sans text-fg-muted';
          number.ariaHidden = 'true';
          number.textContent = String(index + 1);
          const text = document.createElement('span');
          text.className = 'font-bold select-all';
          text.textContent = code;
          const cell = document.createElement('li');
          cell.className = 'flex items-baseline gap-2 py-1.5';
          cell.append(number, text);
          return cell;
        })
      );
    }
    showOnTop(modal);
  }

  // Copy action
  copyBtn?.addEventListener('click', async () => {
    if (currentCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(recoveryCodesText(currentCodes, strings));
      showToast(strings.copied);
    } catch (err) {
      // Clipboard unavailable: the codes stay visible and can be downloaded
      console.error('[mfa] Copying the recovery codes failed:', err);
      showToast(strings.copyFailed, 'warning');
    }
  });

  // Download action
  downloadBtn?.addEventListener('click', () => {
    if (currentCodes.length === 0) return;
    saveRecoveryCodes(currentCodes, strings);
  });

  // Close actions: only the confirm button and Escape, so a stray click beside the codes keeps them on screen
  confirmBtn?.addEventListener('click', () => modal.close());

  return openModal;
}
