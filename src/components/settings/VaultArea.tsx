/**
 * The vault in the settings: whether it is open, a new vault password and new
 * recovery words (audit WP-04). Both ask for a code of the last minutes; back
 * from the code page the member goes on with a button, nothing starts by itself.
 */
import '../../styles/settings.css';
import { useState } from 'react';
import { useOwnIdentity } from './useOwnIdentity';
import VaultPasswordForm from './VaultPasswordForm';
import type { NewPasswordLabels } from '../auth/NewPassword';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import Icon from '../base/Icon';
import UnlockNotice from '../identity/UnlockNotice';
import { VaultSeedPanel } from '../identity/VaultForms';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/identity';
import '../../i18n/parts/settings';
import { askFreshCode, goForCode } from '../../lib/auth/askFreshCode';
import type { AboutMember } from '../../lib/auth/passwordRules';
import { IdentityError } from '../../lib/crypto/identity';
import { forgetSeedUnconfirmed } from '../../lib/crypto/seedConfirmed';
import { renewRecoverySeed } from '../../lib/crypto/vaultActions';
import { shownMessage } from '../../lib/ui/serverMessage';
import { fromSecure, securePath, type SecureStep } from '../../lib/ui/settingsWays';
import { queueToast, showToast } from '../../lib/ui/toast';

export type VaultStep = 'password' | 'words';

interface VaultAreaProps {
  lang: Locale;
  userId: string;
  passwordLabels: NewPasswordLabels;
  about: AboutMember;
  /** Back from the code page */
  next: VaultStep | null;
  /** The steps done so far when it was opened from "Secure your account" */
  secure: readonly SecureStep[] | null;
}

export default function VaultArea({ lang, userId, passwordLabels, about, next, secure }: VaultAreaProps) {
  const { settings, identity: identityLabels, ui } = getTranslations(lang);
  const t = settings.vault;
  const own = useOwnIdentity(userId);
  const identity = own?.state === 'open' ? own.identity : null;
  const [goOn, setGoOn] = useState(next);
  const [view, setView] = useState<'overview' | 'password' | { mnemonic: string }>('overview');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<VaultStep | null>(null);

  const addressOf = (step: VaultStep) => (secure ? fromSecure(`/settings/vault?next=${step}`, secure) : `/settings/vault?next=${step}`);
  const failed = (err: unknown) => {
    console.error('[vault] The change failed:', err instanceof IdentityError ? err.code : 'unknown');
    showToast(shownMessage(err, t.renewFailed), 'danger');
  };

  const start = async (step: VaultStep) => {
    setBusy(step);
    try {
      if (!(await askFreshCode(userId, addressOf(step)))) return;
      setGoOn(null);
      if (step === 'password') setView('password');
      else setAsking(true);
    } catch (err) {
      showToast(shownMessage(err, settings.networkError), 'danger');
    }
    setBusy(null);
  };
  const renew = async () => {
    if (!identity) return;
    setBusy('words');
    try {
      setView({ mnemonic: await renewRecoverySeed(identity) });
    } catch (err) {
      if (err instanceof IdentityError && err.code === 'code-needed') return goForCode(addressOf('words'));
      failed(err);
    }
    setAsking(false);
    setBusy(null);
  };

  if (typeof view === 'object')
    return (
      <VaultSeedPanel
        mnemonic={view.mnemonic}
        labels={identityLabels}
        onDone={() => {
          forgetSeedUnconfirmed(userId);
          if (secure) {
            queueToast(t.renewed);
            return window.location.assign(securePath([...secure, 'words']));
          }
          setView('overview');
          showToast(t.renewed);
        }}
      />
    );
  if (view === 'password' && identity)
    return (
      <section className="realm-settings__part">
        <h3>{t.passwordChange}</h3>
        <VaultPasswordForm
          lang={lang}
          identity={identity}
          labels={passwordLabels}
          about={about}
          onSaved={() => {
            setView('overview');
            showToast(t.passwordSaved);
          }}
          onCancel={() => setView('overview')}
          onCodeNeeded={() => goForCode(addressOf('password'))}
        />
      </section>
    );

  const button = (step: VaultStep, label: string) => (
    <Button className="-ml-3 mt-1" icon={step === 'words' ? 'rotate-ccw' : 'pencil'} busy={busy === step} disabled={!identity || busy !== null} onClick={() => void start(step)}>
      {label}
    </Button>
  );
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <ul className="realm-surface realm-settings-rows">
          <li>
            {own && (
              <>
                <span className="realm-settings-rows__words">
                  {identity ? t.open : t.locked}
                  {identity && <span className="realm-settings-rows__detail">{t.openHint}</span>}
                </span>
                <Icon name={identity ? 'lock-open' : 'lock'} size="1.25rem" />
              </>
            )}
          </li>
        </ul>
        {own?.state === 'locked' && <UnlockNotice labels={identityLabels} variant="primary" />}
        {goOn && identity && <Alert tone="info">{goOn === 'password' ? t.goOnPassword : t.goOnWords}</Alert>}
      </div>
      <section className="realm-settings__part">
        <h3>{t.words}</h3>
        <p>{t.wordsText}</p>
        {button('words', t.renew)}
      </section>
      <section className="realm-settings__part">
        <h3>{t.password}</h3>
        <p>{t.passwordText}</p>
        {button('password', t.passwordChange)}
      </section>
      <ConfirmDialog open={asking} title={t.renewTitle} keepLabel={ui.cancel} label={t.renew} closeLabel={ui.close} busy={busy === 'words'} onConfirm={() => void renew()} onClose={() => setAsking(false)}>
        {t.renewText}
      </ConfirmDialog>
    </div>
  );
}
