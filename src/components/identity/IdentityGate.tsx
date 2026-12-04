/**
 * IdentityGate: renders its children only once the user's encryption keys
 * are unlocked in this tab. Otherwise it offers to create the keys (first
 * character) or to unlock them with the vault password.
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { notifyIdentityUnlocked } from '../../lib/realtime/events';
import {
  createIdentity,
  IdentityError,
  loadIdentityState,
  MIN_VAULT_PASSWORD_LENGTH,
  unlockIdentity,
  type Identity,
  type IdentityState,
} from '../../lib/crypto/identity';

interface IdentityGateProps {
  userId: string;
  labels: TranslationDictionary['identity'];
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
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const minHint = formatMessage(labels.passwordHint, { min: MIN_VAULT_PASSWORD_LENGTH });

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < MIN_VAULT_PASSWORD_LENGTH) {
      setError(formatMessage(labels.passwordTooShort, { min: MIN_VAULT_PASSWORD_LENGTH }));
      return;
    }
    if (password !== confirm) {
      setError(labels.passwordMismatch);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { identity, mnemonic } = await createIdentity(userId, password);
      setView({ kind: 'seed', identity, mnemonic });
    } catch {
      setError(labels.loadFailed);
    } finally {
      setBusy(false);
      setPassword('');
      setConfirm('');
    }
  };

  const handleUnlock = async (event: FormEvent) => {
    event.preventDefault();
    if (view.kind !== 'state' || view.state.state !== 'locked') return;
    setBusy(true);
    setError(null);
    try {
      const identity = await unlockIdentity(userId, password, view.state);
      setView({ kind: 'ready', identity });
      notifyIdentityUnlocked();
    } catch (err) {
      const code = err instanceof IdentityError ? err.code : 'request-failed';
      setError(code === 'wrong-password' ? labels.wrongPassword : code === 'no-password-vault' ? labels.noPasswordVault : labels.loadFailed);
    } finally {
      setBusy(false);
      setPassword('');
    }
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
    return frame(
      <>
        <h2 className="flex items-center gap-2 font-serif font-bold text-lg text-heading">
          <Icon name="key" className="text-gold" />
          {labels.seedTitle}
        </h2>
        <Alert tone="warning">{labels.seedText}</Alert>
        <ol className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-xs">
          {view.mnemonic.split(' ').map((word, index) => (
            <li key={index} className="flex items-center gap-2 p-2 rounded bg-surface-sunken border border-line-subtle">
              <span className="text-fg-faint text-2xs font-sans">{index + 1}.</span>
              <span className="font-bold text-gold">{word}</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="secondary"
            size="sm"
            icon="copy"
            onClick={() => {
              navigator.clipboard
                .writeText(view.mnemonic)
                .then(() => showToast(labels.seedCopied))
                .catch(() => showToast(labels.seedCopyFailed, 'danger'));
            }}
          >
            {labels.seedCopy}
          </Button>
          {/* The button names what the user confirms (feedback 1.2). */}
          <Button variant="primary" icon="check" onClick={() => {
              setView({ kind: 'ready', identity: view.identity });
              notifyIdentityUnlocked();
            }}>
            {labels.seedSaved}
          </Button>
        </div>
      </>,
    );
  }

  const missing = view.state.state === 'missing';
  return frame(
    <form className="space-y-4" onSubmit={missing ? handleCreate : handleUnlock}>
      <h2 className="flex items-center gap-2 font-serif font-bold text-lg text-heading">
        <Icon name={missing ? 'shield-check' : 'lock'} className="text-accent" />
        {missing ? labels.createTitle : labels.unlockTitle}
      </h2>
      <p className="text-sm text-fg-muted leading-relaxed">{missing ? labels.createText : labels.unlockText}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <TextField
        type="password"
        label={labels.passwordLabel}
        value={password}
        onChange={setPassword}
        autoComplete={missing ? 'new-password' : 'current-password'}
        hint={missing ? minHint : undefined}
        required
      />
      {missing && (
        <TextField type="password" label={labels.confirmLabel} value={confirm} onChange={setConfirm} autoComplete="new-password" required />
      )}
      <Button type="submit" variant="primary" icon={missing ? 'key' : 'lock-open'} busy={busy}>
        {busy ? (missing ? labels.creating : labels.unlocking) : missing ? labels.createButton : labels.unlockButton}
      </Button>
    </form>,
  );
}
