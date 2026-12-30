/** The member's own key fingerprint (phase 12), computed from the open vault, never from keys the server reports */
import '../../styles/settings.css';
import { useEffect, useState } from 'react';
import { useOwnIdentity } from './useOwnIdentity';
import Button from '../base/Button';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/settings';
import { fingerprintGroups, hasFullKeys, keyFingerprint } from '../../lib/crypto/fingerprint';
import { copyText } from '../../lib/ui/copyText';

export default function OwnFingerprint({ lang, userId }: { lang: Locale; userId: string }) {
  const { vault: t, appSetup } = getTranslations(lang).settings;
  const own = useOwnIdentity(userId);
  const [digits, setDigits] = useState<string | null>(null);
  const publicKeys = own?.state === 'open' ? own.identity.publicKeys : null;
  useEffect(() => {
    if (publicKeys && hasFullKeys(publicKeys)) void keyFingerprint(userId, publicKeys).then(setDigits);
  }, [publicKeys, userId]);

  const groups = digits ? fingerprintGroups(digits) : null;
  return (
    <div className={`realm-surface px-4 py-3${own?.state === 'locked' ? '' : ' min-h-36'}`}>
      {groups ? (
        <>
          <p className="flex flex-wrap gap-x-3 gap-y-1 font-serif text-xl font-semibold tabular-nums lining-nums select-all">
            {groups.map((group, index) => (
              <span key={index}>{group}</span>
            ))}
          </p>
          <Button size="sm" icon="copy" className="mt-1 -ml-2.5" onClick={() => copyText(groups.join(' '), t.copied, appSetup.copyFailed)}>
            {t.copy}
          </Button>
        </>
      ) : (
        own?.state === 'locked' && <p className="text-fg-secondary">{t.fingerprintLocked}</p>
      )}
    </div>
  );
}
