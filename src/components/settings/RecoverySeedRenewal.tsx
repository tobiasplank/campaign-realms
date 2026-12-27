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
import { loadIdentityState, renewRecoverySeed, type Identity } from '../../lib/crypto/identity';
import { forgetSeedUnconfirmed } from '../../lib/crypto/seedConfirmed';
import { onIdentityUnlocked } from '../../lib/realtime/events';
import { showToast } from '../../lib/ui/toast';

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
      setMnemonic(await renewRecoverySeed(identity));
    } catch (err) {
      console.error('[vault] Renewing the recovery seed failed:', err);
      showToast(t.renewSeedFailed, 'danger');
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
        requireConfirm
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
