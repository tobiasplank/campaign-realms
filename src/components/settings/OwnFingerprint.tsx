/**
 * The user's own key fingerprint in the key vault settings (phase 12). It
 * is computed from the unlocked vault, never from keys the server reports.
 */
import { useEffect, useState } from 'react';
import Button from '../base/Button';
import UnlockNotice from '../identity/UnlockNotice';
import FingerprintDisplay from '../identity/FingerprintDisplay';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import { fingerprintGroups, hasFullKeys, keyFingerprint } from '../../lib/crypto/fingerprint';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import { onIdentityUnlocked } from '../../lib/realtime/events';
import { showToast } from '../../lib/ui/toast';

export default function OwnFingerprint({ lang, userId }: { lang: Locale; userId: string }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.fingerprints;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [digits, setDigits] = useState<string | null>(null);

  useEffect(() => {
    const check = () =>
      void loadIdentityState(userId)
        .then((state) => {
          if (state.state === 'unlocked') setIdentity(state.identity);
        })
        .catch(() => undefined);
    check();
    return onIdentityUnlocked(check);
  }, [userId]);
  useEffect(() => {
    if (identity && hasFullKeys(identity.publicKeys)) void keyFingerprint(userId, identity.publicKeys).then(setDigits);
  }, [identity, userId]);

  if (digits) {
    return (
      <div className="space-y-3">
        <FingerprintDisplay digits={digits} label={t.yours} />
        <Button
          size="sm"
          variant="ghost"
          icon="copy"
          onClick={() => void navigator.clipboard.writeText(fingerprintGroups(digits).join(' ')).then(() => showToast(t.copied))}
        >
          {t.copy}
        </Button>
      </div>
    );
  }
  return <UnlockNotice labels={dictionary.identity} text={t.unlock} />;
}
