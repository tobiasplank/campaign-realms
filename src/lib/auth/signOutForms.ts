/**
 * Every sign-out button. What the browser keeps for the account, the unlocked
 * keys and the counts of the campaign menu, goes before the request leaves,
 * so it is gone even when the server can't be reached.
 */
import { endMenuUse } from '../campaign/menuUseStore';
import { clearIdentitySession } from '../crypto/identitySession';
import { markSignedOut } from './signInMark';

/** Called by every page part with a form that posts to /api/auth/logout (signOutForms.test.ts finds one that forgets it) */
export function watchSignOut(): void {
  document.querySelectorAll<HTMLFormElement>('form[action="/api/auth/logout"]').forEach((form) => {
    // Two parts of a page may both call this
    if (form.dataset.signOut) return;
    form.dataset.signOut = 'watched';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (form.dataset.signOut === 'leaving') return;
      form.dataset.signOut = 'leaving';
      endMenuUse();
      markSignedOut();
      // `submit()` sends the form without this listener
      void clearIdentitySession()
        .catch(() => undefined)
        .then(() => {
          // Who comes back from a failed request can press it again
          form.dataset.signOut = 'watched';
          form.submit();
        });
    });
  });
}
