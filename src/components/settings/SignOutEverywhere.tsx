/**
 * Ends every sign-in of the account, for a lost device or a borrowed one.
 * "Sign out" in the menu ends only this browser's (its route is the same). Asks first ([UI-7]).
 */
import { useState } from 'react';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import { getTranslations, type Locale } from '../../i18n';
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
  variant?: 'danger' | 'primary';
}

export default function SignOutEverywhere({ lang, userId, back, variant = 'danger' }: SignOutEverywhereProps) {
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
      <Button variant={variant} icon={variant === 'danger' ? 'log-out' : undefined} onClick={() => setAsking(true)}>
        {t.button}
      </Button>
      <ConfirmDialog open={asking} title={t.question} keepLabel={dictionary.ui.cancel} label={t.button} closeLabel={dictionary.ui.close} busy={busy} onConfirm={() => void signOut()} onClose={() => setAsking(false)}>
        {t.questionText}
      </ConfirmDialog>
    </>
  );
}
