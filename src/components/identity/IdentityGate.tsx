/**
 * IdentityGate: renders its children only once the user's encryption keys
 * are unlocked in this browser. Otherwise it offers to create the keys or to
 * unlock them with the vault password (or restore them with the seed). The
 * forms live in VaultForms.tsx and are shared with /onboarding/vault and
 * /login/unlock.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { notifyIdentityUnlocked, onIdentityUnlocked } from '../../lib/realtime/events';
import { loadIdentityState, type Identity, type IdentityState } from '../../lib/crypto/identity';
import { VaultCreateForm, VaultSeedPanel, VaultUnlockForm, type IdentityLabels } from './VaultForms';

interface IdentityGateProps {
  userId: string;
  labels: IdentityLabels;
  /** Compact panel (dashboard) instead of the full-width card */
  compact?: boolean;
  children: (identity: Identity) => ReactNode;
}

type View =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'state'; state: Exclude<IdentityState, { state: 'unlocked' }> }
  | { kind: 'seed'; identity: Identity; mnemonic: string }
  | { kind: 'ready'; identity: Identity };

export default function IdentityGate({ userId, labels, compact = false, children }: IdentityGateProps) {
  const [view, setView] = useState<View>({ kind: 'loading' });

  const load = useCallback(async () => {
    setView({ kind: 'loading' });
    try {
      const state = await loadIdentityState(userId);
      setView(state.state === 'unlocked' ? { kind: 'ready', identity: state.identity } : { kind: 'state', state });
    } catch {
      setView({ kind: 'error' });
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Unlocked by another island or another tab of this browser
  const waiting = view.kind === 'state';
  useEffect(() => (waiting ? onIdentityUnlocked(() => void load()) : undefined), [waiting, load]);

  const ready = (identity: Identity) => {
    setView({ kind: 'ready', identity });
    notifyIdentityUnlocked();
  };

  if (view.kind === 'ready') return <>{children(view.identity)}</>;

  const frame = (content: ReactNode) => (
    <div className={compact ? 'max-w-lg space-y-4' : 'max-w-xl mx-auto my-10 space-y-5 p-6 rounded-xl border border-line bg-surface'}>
      {content}
    </div>
  );

  if (view.kind === 'loading') {
    return frame(
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {labels.loading}
      </p>,
    );
  }

  if (view.kind === 'error') {
    return frame(
      <>
        <Alert tone="danger">{labels.loadFailed}</Alert>
        <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={() => void load()}>
          {labels.retry}
        </Button>
      </>,
    );
  }

  if (view.kind === 'seed') {
    return frame(<VaultSeedPanel mnemonic={view.mnemonic} labels={labels} onDone={() => ready(view.identity)} />);
  }

  if (view.state.state === 'missing') {
    return frame(
      <VaultCreateForm userId={userId} labels={labels} onCreated={(identity, mnemonic) => setView({ kind: 'seed', identity, mnemonic })} />,
    );
  }

  return frame(<VaultUnlockForm userId={userId} state={view.state} labels={labels} onUnlocked={ready} />);
}
