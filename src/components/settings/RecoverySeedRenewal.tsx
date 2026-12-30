/**
 * Replaces the recovery seed in the key vault settings (audit WP-04). The
 * new seed re-encrypts the unlocked keys in the browser; the old seed stops
 * working. The words are shown once with the same panel as at vault setup.
 */
import { useEffect, useState } from 'react';
import ConfirmButton from '../base/ConfirmButton';
import UnlockNotice from '../identity/UnlockNotice';
import { VaultSeedPanel } from '../identity/VaultForms';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import '../../i18n/parts/settings';
import { askFreshCode, goForCode } from '../../lib/auth/askFreshCode';
import { IdentityError, loadIdentityState, type Identity } from '../../lib/crypto/identity';
import { renewRecoverySeed } from '../../lib/crypto/vaultActions';
import { forgetSeedUnconfirmed } from '../../lib/crypto/seedConfirmed';
import { onIdentityUnlocked } from '../../lib/realtime/events';
import { shownMessage } from '../../lib/ui/serverMessage';
import { showToast } from '../../lib/ui/toast';

const here = () => window.location.pathname + window.location.search;

export default function RecoverySeedRenewal({ lang, userId }: { lang: Locale; userId: string }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.settings.vault;
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mnemonic, setMnemonic] = useState<string | null>(null);
  // Unlocked in the other tab: the button is back, and the question is asked again
  useEffect(() => (locked ? onIdentityUnlocked(() => setLocked(false)) : undefined), [locked]);

  const renew = async (identity: Identity) => {
    setBusy(true);
    try {
      // Without a code from the last minutes the page goes for one and comes back
      if (await askFreshCode(userId, here())) setMnemonic(await renewRecoverySeed(identity));
    } catch (err) {
      if (err instanceof IdentityError && err.code === 'code-needed') return goForCode(here());
      console.error('[vault] Renewing the recovery seed failed:', err);
      showToast(shownMessage(err, t.renewSeedFailed), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    const state = await loadIdentityState(userId).catch(() => null);
    if (state?.state === 'unlocked') await renew(state.identity);
    else setLocked(true);
  };

  if (mnemonic) {
    return (
      <VaultSeedPanel
        mnemonic={mnemonic}
        labels={dictionary.identity}
        onDone={() => {
          forgetSeedUnconfirmed(userId);
          setMnemonic(null);
          showToast(t.renewSeedDone, 'success');
        }}
      />
    );
  }
  if (locked) return <UnlockNotice labels={dictionary.identity} />;
  return (
    <div className="space-y-3">
      <p className="text-xs text-fg-muted">{t.renewSeedHint}</p>
      <ConfirmButton variant="secondary" icon="key" confirmLabel={t.renewSeedConfirm} busy={busy} onConfirm={start}>
        {t.renewSeedButton}
      </ConfirmButton>
    </div>
  );
}
