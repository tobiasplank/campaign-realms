/**
 * Replaces the recovery seed in the key vault settings (audit WP-04). The
 * new seed re-encrypts the unlocked keys in the browser; the old seed stops
 * working. The words are shown once with the same panel as at vault setup.
 */
import { useState } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import IdentityGate from '../identity/IdentityGate';
import { VaultSeedPanel } from '../identity/VaultForms';
import { getTranslations, type Locale } from '../../i18n';
import { loadIdentityState, renewRecoverySeed, type Identity } from '../../lib/crypto/identity';
import { showToast } from '../../lib/ui/toast';

export default function RecoverySeedRenewal({ lang, userId }: { lang: Locale; userId: string }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.settings.vault;
  const [unlocking, setUnlocking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mnemonic, setMnemonic] = useState<string | null>(null);

  const renew = async (identity: Identity) => {
    setBusy(true);
    try {
      setMnemonic(await renewRecoverySeed(identity));
    } catch (err) {
      console.error('[vault] Renewing the recovery seed failed:', err);
      showToast(t.renewSeedFailed, 'danger');
    } finally {
      setBusy(false);
      setUnlocking(false);
    }
  };

  const start = async () => {
    const state = await loadIdentityState(userId).catch(() => null);
    if (state?.state === 'unlocked') await renew(state.identity);
    else setUnlocking(true);
  };

  if (mnemonic) {
    return (
      <VaultSeedPanel
        mnemonic={mnemonic}
        labels={dictionary.identity}
        requireConfirm
        onDone={() => {
          setMnemonic(null);
          showToast(t.renewSeedDone, 'success');
        }}
      />
    );
  }
  if (unlocking) {
    return (
      <div className="space-y-3">
        <IdentityGate userId={userId} labels={dictionary.identity} compact>
          {(identity) => (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" size="sm" icon="key" busy={busy} onClick={() => void renew(identity)}>
                {t.renewSeedButton}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setUnlocking(false)} disabled={busy}>
                {t.renewSeedCancel}
              </Button>
            </div>
          )}
        </IdentityGate>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-fg-muted">{t.renewSeedHint}</p>
      <ConfirmButton variant="secondary" icon="key" confirmLabel={t.renewSeedConfirm} busy={busy} onConfirm={start}>
        {t.renewSeedButton}
      </ConfirmButton>
    </div>
  );
}
