/**
 * Full-page vault steps:
 * - `onboarding` (/onboarding/vault): second step of the registration. Create
 *   the vault, store the recovery seed, then continue to the target.
 * - `unlock` (/login/unlock): step after login. Unlock the vault for this
 *   browser (or restore it with the seed), or continue without unlocking.
 *   Every page with locked keys leads here (src/lib/ui/unlockStep.ts); in a
 *   tab of its own (`ownTab`) it closes itself afterwards.
 * Both skip themselves when nothing is left to do.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { loadIdentityState, type IdentityState } from '../../lib/crypto/identity';
import { keepsIdentity } from '../../lib/crypto/identitySession';
import { forgetSeedUnconfirmed, isSeedUnconfirmed } from '../../lib/crypto/seedConfirmed';
import { onIdentityUnlocked } from '../../lib/realtime/events';
import { forgetUnlockRedirect } from '../../lib/ui/unlockStep';
import { VaultCreateForm, VaultSeedPanel, VaultUnlockForm, type IdentityLabels } from './VaultForms';

interface VaultFlowProps {
  mode: 'onboarding' | 'unlock';
  userId: string;
  labels: IdentityLabels;
  /** Where to go afterwards (already checked by safeRedirectPath) */
  redirect: string;
  /** Opened beside a page with unsaved work: close this tab instead of going on */
  ownTab?: boolean;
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

export default function VaultFlow({ mode, userId, labels, redirect, ownTab = false }: VaultFlowProps) {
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

  if (view.kind === 'error') {
    return (
      <div className="space-y-4">
        <Alert tone="danger">{labels.loadFailed}</Alert>
        <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={() => setAttempt((count) => count + 1)}>
          {labels.retry}
        </Button>
      </div>
    );
  }

  if (view.kind === 'done') return <Alert tone="success">{labels.unlockedClose}</Alert>;

  if (view.kind === 'no-seed') {
    return (
      <div className="space-y-4">
        <Alert tone="info">{labels.seedUnconfirmed}</Alert>
        <Button variant="primary" size="sm" onClick={leave}>
          {labels.continue}
        </Button>
      </div>
    );
  }

  if (view.kind === 'not-kept') {
    return (
      <div className="space-y-4">
        <Alert tone="warning">{labels.notKept}</Alert>
        {view.noSeed && <Alert tone="info">{labels.seedUnconfirmed}</Alert>}
        <a href={redirect} className="realm-btn realm-btn--secondary realm-btn--sm">
          {labels.continue}
        </a>
      </div>
    );
  }

  const step = mode === 'onboarding' && <p className="text-2xs font-semibold uppercase tracking-wide text-fg-muted">{labels.stepVault}</p>;

  if (view.kind === 'create') {
    return (
      <div className="space-y-3">
        {step}
        <VaultCreateForm userId={userId} labels={labels} onCreated={(_identity, mnemonic) => (mnemonic ? setView({ kind: 'seed', mnemonic }) : void finish(true))} />
      </div>
    );
  }

  if (view.kind === 'seed') {
    return (
      <div className="space-y-3">
        {step}
        <VaultSeedPanel mnemonic={view.mnemonic} labels={labels} requireConfirm onDone={leave} />
      </div>
    );
  }

  return (
    <VaultUnlockForm
      userId={userId}
      state={view.state}
      labels={labels}
      onUnlocked={() => void finish()}
      footer={
        !ownTab && (
          <a href={redirect} className="text-xs text-fg-muted underline-offset-2 hover:underline hover:text-fg">
            {labels.unlockLater}
          </a>
        )
      }
    />
  );
}
