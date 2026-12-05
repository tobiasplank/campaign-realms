/**
 * The address waiting for its confirmation (phase 13), handed from the
 * register and login forms to the check-email page. It lives in
 * sessionStorage, never in the URL, so it stays out of logs and history.
 */
const KEY = 'realm-pending-confirmation';

export function rememberPendingEmail(email: string): void {
  try {
    sessionStorage.setItem(KEY, email);
  } catch {
    // Storage unavailable: the page then asks for the address
  }
}

export function pendingEmail(): string {
  try {
    return sessionStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}
