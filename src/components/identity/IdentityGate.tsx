/**
 * IdentityGate: renders its children only once the user's encryption keys
 * are unlocked in this browser. Otherwise the page goes to the unlock step
 * (/login/unlock, which passes accounts without keys on to
 * /onboarding/vault) and comes back afterwards; where it must not leave, a
 * notice leads there (src/lib/ui/unlockStep.ts). No password field here.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { onIdentityUnlocked } from '../../lib/realtime/events';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import { forgetUnlockRedirect, redirectToUnlock } from '../../lib/ui/unlockStep';
import UnlockNotice from './UnlockNotice';
import type { IdentityLabels } from './VaultForms';

interface IdentityGateProps {
  userId: string;
  labels: IdentityLabels;
  /** Compact panel (dashboard) instead of the full-width card */
  compact?: boolean;
  /** The page has a main button of its own */
  quiet?: boolean;
  /** The page says elsewhere that the keys are locked: shown instead of the notice */
  locked?: ReactNode;
  /** Shown while the keys are looked up, in the size of the content; otherwise a short line */
  placeholder?: ReactNode;
  children: (identity: Identity) => ReactNode;
}

type View =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'locked' }
  | { kind: 'ready'; identity: Identity };

export default function IdentityGate({ userId, labels, compact = false, quiet = false, locked, placeholder, children }: IdentityGateProps) {
  const [view, setView] = useState<View>({ kind: 'loading' });

  const load = useCallback(async () => {
    setView({ kind: 'loading' });
    try {
      const state = await loadIdentityState(userId);
      if (state.state === 'unlocked') {
        forgetUnlockRedirect();
        setView({ kind: 'ready', identity: state.identity });
      } else if (!redirectToUnlock()) {
        setView({ kind: 'locked' });
      }
    } catch {
      setView({ kind: 'error' });
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Unlocked by another island or another tab of this browser
  const waiting = view.kind === 'locked';
  useEffect(() => (waiting ? onIdentityUnlocked(() => void load()) : undefined), [waiting, load]);

  if (view.kind === 'ready') return <>{children(view.identity)}</>;

  const frame = (content: ReactNode) => (
    <div className={compact ? 'max-w-lg space-y-4' : 'max-w-xl mx-auto my-10 space-y-5 p-6 rounded-xl border border-line bg-surface'}>
      {content}
    </div>
  );

  if (view.kind === 'loading' && placeholder !== undefined) return <>{placeholder}</>;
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

  if (locked !== undefined) return <>{locked}</>;
  return frame(<UnlockNotice labels={labels} variant={quiet ? 'secondary' : 'primary'} />);
}
