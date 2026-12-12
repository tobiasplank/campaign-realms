/**
 * The user's own key fingerprint in the key vault settings (phase 12). It
 * is computed from the unlocked vault, never from keys the server reports.
 */
import { useEffect, useState } from 'react';
import Button from '../base/Button';
import IdentityGate from '../identity/IdentityGate';
import FingerprintDisplay from '../identity/FingerprintDisplay';
import { getTranslations, type Locale } from '../../i18n';
import { fingerprintGroups, hasFullKeys, keyFingerprint } from '../../lib/crypto/fingerprint';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import { showToast } from '../../lib/ui/toast';

export default function OwnFingerprint({ lang, userId }: { lang: Locale; userId: string }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.fingerprints;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [digits, setDigits] = useState<string | null>(null);

  useEffect(() => {
    void loadIdentityState(userId).then((state) => {
      if (state.state === 'unlocked') setIdentity(state.identity);
    });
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
  if (unlocking) {
    return (
      <IdentityGate userId={userId} labels={dictionary.identity} compact>
        {(unlocked) => <Unlocked identity={unlocked} onIdentity={setIdentity} />}
      </IdentityGate>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-fg-muted">{t.unlock}</p>
      <Button size="sm" variant="secondary" icon="lock-open" onClick={() => setUnlocking(true)}>
        {dictionary.campaignKeys.status.unlock}
      </Button>
    </div>
  );
}

function Unlocked({ identity, onIdentity }: { identity: Identity; onIdentity: (identity: Identity) => void }) {
  useEffect(() => onIdentity(identity), [identity, onIdentity]);
  return null;
}
