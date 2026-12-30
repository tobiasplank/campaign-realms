/**
 * Ends every sign-in of the account, for a lost device or a borrowed one.
 * "Sign out" in the menu ends only this browser's (its route is the same). Asks first ([UI-7]).
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/settings';
import { apiFetch } from '../../lib/api/request';
import { ACCOUNT_HEADER } from '../../lib/auth/accountGuard';
import { endMenuUse } from '../../lib/campaign/menuUseStore';
import { clearIdentitySession } from '../../lib/crypto/identitySession';
import { showToast } from '../../lib/ui/toast';

interface SignOutEverywhereProps {
  lang: Locale;
  userId: string;
  /** The page to go on with after signing in again */
  back?: string;
  /** The next step of "Secure your account" */
  next?: boolean;
}

export default function SignOutEverywhere({ lang, userId, back, next = false }: SignOutEverywhereProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.settings.devices;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    setBusy(true);
    try {
      // The keys of this browser go first, as with "Sign out": they are gone also when no answer comes
      await clearIdentitySession();
      const response = await apiFetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', [ACCOUNT_HEADER]: userId }, body: JSON.stringify({ scope: 'everywhere' }) });
      if (!response.ok) throw new Error(`status ${response.status}`);
      endMenuUse();
      window.location.assign(back ? `/login?redirect=${encodeURIComponent(back)}` : '/login');
    } catch (err) {
      console.error('[auth] Signing out everywhere failed:', err instanceof Error ? err.message : 'unknown');
      showToast(t.failed, 'danger');
      setBusy(false);
      setAsking(false);
    }
  };

  return (
    <>
      <Button variant={next ? 'primary' : 'danger'} icon={next ? undefined : 'log-out'} onClick={() => setAsking(true)}>
        {t.button}
      </Button>
      <Dialog open={asking} title={t.question} closeLabel={dictionary.ui.close} size="sm" onClose={() => setAsking(false)}>
        <p>{t.questionText}</p>
        <div className="mt-6 flex flex-col items-center gap-1">
          <Button variant="primary" className="w-full max-w-80" busy={busy} onClick={() => void signOut()}>
            {t.button}
          </Button>
          <Button variant="ghost" onClick={() => setAsking(false)}>
            {dictionary.ui.cancel}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
