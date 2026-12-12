/**
 * Full-page vault steps:
 * - `onboarding` (/onboarding/vault): second step of the registration. Create
 *   the vault, store the recovery seed, then continue to the target.
 * - `unlock` (/login/unlock): step after login. Unlock the vault for this
 *   browser (or restore it with the seed), or continue without unlocking.
 * Both skip themselves when nothing is left to do.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { loadIdentityState, type IdentityState } from '../../lib/crypto/identity';
import { VaultCreateForm, VaultSeedPanel, VaultUnlockForm, type IdentityLabels } from './VaultForms';

interface VaultFlowProps {
  mode: 'onboarding' | 'unlock';
  userId: string;
  labels: IdentityLabels;
  /** Where to go afterwards (already checked by safeRedirectPath) */
  redirect: string;
}

type View =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'create' }
  | { kind: 'seed'; mnemonic: string }
  | { kind: 'unlock'; state: Extract<IdentityState, { state: 'locked' }> };

const go = (path: string) => window.location.assign(path);

export default function VaultFlow({ mode, userId, labels, redirect }: VaultFlowProps) {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadIdentityState(userId)
      .then((state) => {
        if (cancelled) return;
        if (state.state === 'unlocked') return go(redirect);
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
  }, [mode, userId, redirect, attempt]);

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

  const step = mode === 'onboarding' && <p className="text-2xs font-semibold uppercase tracking-wide text-fg-muted">{labels.stepVault}</p>;

  if (view.kind === 'create') {
    return (
      <div className="space-y-3">
        {step}
        <VaultCreateForm userId={userId} labels={labels} onCreated={(_identity, mnemonic) => setView({ kind: 'seed', mnemonic })} />
      </div>
    );
  }

  if (view.kind === 'seed') {
    return (
      <div className="space-y-3">
        {step}
        <VaultSeedPanel mnemonic={view.mnemonic} labels={labels} requireConfirm onDone={() => go(redirect)} />
      </div>
    );
  }

  return (
    <VaultUnlockForm
      userId={userId}
      state={view.state}
      labels={labels}
      onUnlocked={() => go(redirect)}
      footer={
        <a href={redirect} className="text-xs text-fg-muted underline-offset-2 hover:underline hover:text-fg">
          {labels.unlockLater}
        </a>
      }
    />
  );
}
