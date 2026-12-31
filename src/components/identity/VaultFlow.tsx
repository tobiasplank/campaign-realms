/**
 * Full-page vault steps:
 * - `onboarding` (/onboarding/vault): last step of the registration. Create
 *   the vault, store the recovery seed, then continue to the target.
 * - `unlock` (/login/unlock): step after login. Unlock the vault for this
 *   browser (or restore it with the seed), or continue without unlocking.
 *   Every page with locked keys leads here (src/lib/ui/unlockStep.ts); in a
 *   tab of its own (`ownTab`) it closes itself afterwards.
 * Both skip themselves when nothing is left to do.
 */
import '../../styles/auth.css';
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import StepTitle from '../auth/StepTitle';
import { loadIdentityState, type IdentityState } from '../../lib/crypto/identity';
import { keepsIdentity } from '../../lib/crypto/identitySession';
import { forgetSeedUnconfirmed, isSeedUnconfirmed } from '../../lib/crypto/seedConfirmed';
import { onIdentityUnlocked } from '../../lib/realtime/events';
import type { AlertTone } from '../../lib/ui/alert';
import { leadSentence } from '../../lib/ui/leadSentence';
import { forgetUnlockRedirect } from '../../lib/ui/unlockStep';
import { VaultCreateForm, VaultSeedPanel, VaultUnlockForm, type IdentityLabels, type NewVaultPassword } from './VaultForms';

interface VaultFlowProps extends NewVaultPassword {
  mode: 'onboarding' | 'unlock';
  userId: string;
  labels: IdentityLabels;
  /** Where to go afterwards (already checked by safeRedirectPath) */
  redirect: string;
  /** Opened beside a page with unsaved work: close this tab instead of going on */
  ownTab?: boolean;
  /** Back from the code page to the 12 words */
  bySeed?: boolean;
}

type View =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'create' }
  | { kind: 'seed'; mnemonic: string }
  /** The words of this vault were never confirmed as kept, or are not known here */
  | { kind: 'no-seed' }
  | { kind: 'done' }
  | { kind: 'not-kept'; noSeed: boolean }
  | { kind: 'unlock'; state: Extract<IdentityState, { state: 'locked' }> };

/** The step leaves no entry in the history, so "back" never leads into it */
const go = (path: string) => window.location.replace(path);

export default function VaultFlow({ mode, userId, labels, redirect, newPassword, about, ownTab = false, bySeed = false }: VaultFlowProps) {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  const leave = useCallback(() => {
    forgetSeedUnconfirmed(userId);
    forgetUnlockRedirect();
    if (!ownTab) return go(redirect);
    setView({ kind: 'done' });
    window.close();
  }, [userId, ownTab, redirect]);

  const finish = useCallback(async (seedUnknown = false) => {
    const noSeed = seedUnknown || isSeedUnconfirmed(userId);
    if (!(await keepsIdentity(userId))) return setView({ kind: 'not-kept', noSeed });
    if (noSeed) return setView({ kind: 'no-seed' });
    leave();
  }, [userId, leave]);

  useEffect(() => {
    let cancelled = false;
    loadIdentityState(userId)
      .then((state) => {
        if (cancelled) return;
        if (state.state === 'unlocked') return void finish();
        if (state.state === 'missing') {
          if (mode === 'unlock') return go(`/onboarding/vault?redirect=${encodeURIComponent(redirect)}`);
          return setView({ kind: 'create' });
        }
        // A vault exists: onboarding is done, only unlocking is left
        if (mode === 'onboarding') return go(`/login/unlock?redirect=${encodeURIComponent(redirect)}`);
        setView({ kind: 'unlock', state });
      })
      .catch(() => {
        if (!cancelled) setView({ kind: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [mode, userId, redirect, attempt, finish]);

  // Unlocked in another tab meanwhile: nothing left to ask
  const asking = view.kind === 'unlock';
  useEffect(() => (asking ? onIdentityUnlocked(() => void finish()) : undefined), [asking, finish]);

  if (view.kind === 'loading') {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {labels.loading}
      </p>
    );
  }

  const title = mode === 'onboarding' ? labels.createTitle : labels.unlockTitle;
  const note = (tone: AlertTone, message: string) => {
    const lead = leadSentence(message);
    return (
      <Alert tone={tone} title={lead.title}>
        {lead.text}
      </Alert>
    );
  };

  if (view.kind === 'error') {
    return (
      <div className="space-y-4">
        <StepTitle>{title}</StepTitle>
        {note('warning', labels.loadFailed)}
        <div className="realm-auth__ways">
          <Button variant="primary" onClick={() => setAttempt((count) => count + 1)}>
            {labels.retry}
          </Button>
        </div>
      </div>
    );
  }

  if (view.kind === 'done') {
    return (
      <div className="space-y-4">
        <StepTitle focus>{title}</StepTitle>
        {note('success', labels.unlockedClose)}
      </div>
    );
  }

  if (view.kind === 'no-seed') {
    return (
      <div className="space-y-4">
        <StepTitle focus>{title}</StepTitle>
        {note('info', labels.seedUnconfirmed)}
        <div className="realm-auth__ways">
          <Button variant="primary" onClick={leave}>
            {labels.continue}
          </Button>
        </div>
      </div>
    );
  }

  if (view.kind === 'not-kept') {
    return (
      <div className="space-y-4">
        <StepTitle focus>{title}</StepTitle>
        {note('warning', labels.notKept)}
        {view.noSeed && note('info', labels.seedUnconfirmed)}
        <div className="realm-auth__ways">
          <a href={redirect} className="realm-btn realm-btn--ghost realm-btn--md">
            {labels.continue}
          </a>
        </div>
      </div>
    );
  }

  if (view.kind === 'create') {
    return <VaultCreateForm userId={userId} labels={labels} newPassword={newPassword} about={about} onCreated={(_identity, mnemonic) => (mnemonic ? setView({ kind: 'seed', mnemonic }) : void finish(true))} />;
  }

  if (view.kind === 'seed') {
    return <VaultSeedPanel mnemonic={view.mnemonic} labels={labels} step onDone={leave} />;
  }

  return (
    <VaultUnlockForm
      userId={userId}
      state={view.state}
      labels={labels}
      newPassword={newPassword}
      about={about}
      bySeed={bySeed}
      onUnlocked={() => void finish()}
      footer={
        !ownTab && (
          <a href={redirect} className="realm-btn realm-btn--ghost realm-btn--md">
            {labels.unlockLater}
          </a>
        )
      }
    />
  );
}
