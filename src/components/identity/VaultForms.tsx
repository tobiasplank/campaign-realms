/**
 * Building blocks of the vault flows, shared by the vault onboarding after
 * registration (/onboarding/vault) and the unlock step (/login/unlock). The
 * vault password is never asked for anywhere else (FB-1).
 */
import { useState, type SubmitEvent, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { fieldText } from '../../lib/ui/fieldText';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import {
  createIdentity,
  IdentityError,
  MIN_VAULT_PASSWORD_LENGTH,
  recoverIdentityWithSeed,
  unlockIdentity,
  type Identity,
  type IdentityState,
} from '../../lib/crypto/identity';

export type IdentityLabels = TranslationDictionary['identity'];
type LockedState = Extract<IdentityState, { state: 'locked' }>;

function errorFor(labels: IdentityLabels, err: unknown): string {
  const code = err instanceof IdentityError ? err.code : 'request-failed';
  switch (code) {
    case 'wrong-password':
      return labels.wrongPassword;
    case 'no-password-vault':
      return labels.noPasswordVault;
    case 'wrong-seed':
      return labels.wrongSeed;
    case 'no-recovery-vault':
      return labels.noRecoveryVault;
    case 'seed-outdated':
      return labels.seedOutdated;
    case 'vault-exists':
      return labels.vaultExists;
    case 'device-unable':
      return labels.deviceUnable;
    default:
      return labels.loadFailed;
  }
}

function validateNewPassword(labels: IdentityLabels, password: string, confirm: string): string | null {
  if (password.length < MIN_VAULT_PASSWORD_LENGTH) return formatMessage(labels.passwordTooShort, { min: MIN_VAULT_PASSWORD_LENGTH });
  if (password !== confirm) return labels.passwordMismatch;
  return null;
}

/** Heading with icon used by every vault panel */
export function VaultHeading({ icon, children }: { icon: 'shield-check' | 'lock' | 'key'; children: ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 font-serif font-bold text-lg text-heading">
      <Icon name={icon} className={icon === 'key' ? 'text-gold' : 'text-accent'} />
      {children}
    </h2>
  );
}

/** Choose a vault password and create the keys */
export function VaultCreateForm({
  userId,
  labels,
  onCreated,
}: {
  userId: string;
  labels: IdentityLabels;
  /** Without words when the vault was made on another device, which showed them */
  onCreated: (identity: Identity, mnemonic: string | null) => void;
}) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    const chosen = fieldText(event.currentTarget, 'password');
    const invalid = validateNewPassword(labels, chosen, fieldText(event.currentTarget, 'confirm'));
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { identity, mnemonic } = await createIdentity(userId, chosen);
      onCreated(identity, mnemonic);
    } catch (err) {
      setError(errorFor(labels, err));
    } finally {
      setBusy(false);
      setPassword('');
      setConfirm('');
    }
  };

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <VaultHeading icon="shield-check">{labels.createTitle}</VaultHeading>
      <p className="text-sm text-fg-muted leading-relaxed">{labels.createText}</p>
      <p className="text-xs text-fg-muted leading-relaxed">{labels.differentPasswordHint}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      {/* Hidden username lets password managers keep the vault password apart from the login */}
      <input type="text" name="username" autoComplete="username" value={`vault:${userId}`} readOnly hidden />
      <TextField
        type="password"
        label={labels.passwordLabel}
        field="password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        hint={formatMessage(labels.passwordHint, { min: MIN_VAULT_PASSWORD_LENGTH })}
        required
      />
      <TextField type="password" label={labels.confirmLabel} field="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" required />
      <Button type="submit" variant="primary" icon="key" busy={busy}>
        {busy ? labels.creating : labels.createButton}
      </Button>
    </form>
  );
}

/** Shows the recovery seed once; with `requireConfirm` the user must tick that it is stored */
export function VaultSeedPanel({
  mnemonic,
  labels,
  onDone,
  requireConfirm = false,
}: {
  mnemonic: string;
  labels: IdentityLabels;
  onDone: () => void;
  requireConfirm?: boolean;
}) {
  const [confirmed, setConfirmed] = useState(false);

  const download = () => {
    const words = mnemonic.split(' ').map((word, index) => `${index + 1}. ${word}`).join('\n');
    const blob = new Blob([`${labels.seedFileHeader}\n\n${words}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = labels.seedFileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <VaultHeading icon="key">{labels.seedTitle}</VaultHeading>
      <Alert tone="warning">{labels.seedText}</Alert>
      <ol className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-xs">
        {mnemonic.split(' ').map((word, index) => (
          <li key={index} className="flex items-center gap-2 p-2 rounded bg-surface-sunken border border-line-subtle">
            <span className="text-fg-faint text-2xs font-sans">{index + 1}.</span>
            <span className="font-bold text-gold">{word}</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          icon="copy"
          onClick={() => {
            navigator.clipboard
              .writeText(mnemonic)
              .then(() => showToast(labels.seedCopied))
              .catch(() => showToast(labels.seedCopyFailed, 'danger'));
          }}
        >
          {labels.seedCopy}
        </Button>
        <Button variant="secondary" size="sm" icon="download" onClick={download}>
          {labels.seedDownload}
        </Button>
      </div>
      {requireConfirm && <Checkbox checked={confirmed} onChange={setConfirmed} label={labels.seedConfirmCheck} />}
      <div className="flex justify-end">
        {/* The button names what the user confirms (feedback 1.2). */}
        <Button variant="primary" icon="check" disabled={requireConfirm && !confirmed} onClick={onDone}>
          {requireConfirm ? labels.continue : labels.seedSaved}
        </Button>
      </div>
    </div>
  );
}

/** Unlock with the vault password, or restore with the recovery seed */
export function VaultUnlockForm({
  userId,
  state,
  labels,
  onUnlocked,
  footer,
}: {
  userId: string;
  state: LockedState;
  labels: IdentityLabels;
  onUnlocked: (identity: Identity) => void;
  /** Extra actions below the form (e.g. "Unlock later") */
  footer?: ReactNode;
}) {
  const [mode, setMode] = useState<'password' | 'seed'>('password');
  const [password, setPassword] = useState('');
  const [mnemonic, setMnemonic] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: 'password' | 'seed') => {
    setMode(next);
    setError(null);
  };

  const handleUnlock = async (event: SubmitEvent) => {
    event.preventDefault();
    const typed = fieldText(event.currentTarget, 'password');
    setBusy(true);
    setError(null);
    try {
      onUnlocked(await unlockIdentity(userId, typed, state));
    } catch (err) {
      setError(errorFor(labels, err));
    } finally {
      setBusy(false);
      setPassword('');
    }
  };

  const handleRecover = async (event: SubmitEvent) => {
    event.preventDefault();
    const chosen = fieldText(event.currentTarget, 'password');
    const words = fieldText(event.currentTarget, 'seed');
    const invalid = validateNewPassword(labels, chosen, fieldText(event.currentTarget, 'confirm'));
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onUnlocked(await recoverIdentityWithSeed(userId, words, chosen, state));
    } catch (err) {
      setError(errorFor(labels, err));
    } finally {
      setBusy(false);
      setNewPassword('');
      setConfirm('');
    }
  };

  if (mode === 'seed') {
    return (
      <form className="space-y-4" onSubmit={handleRecover}>
        <VaultHeading icon="key">{labels.recoverTitle}</VaultHeading>
        <p className="text-sm text-fg-muted leading-relaxed">{labels.recoverText}</p>
        {error && <Alert tone="danger">{error}</Alert>}
        <input type="text" name="username" autoComplete="username" value={`vault:${userId}`} readOnly hidden />
        <TextField label={labels.seedLabel} field="seed" value={mnemonic} onChange={setMnemonic} rows={3} autoComplete="off" required />
        <TextField
          type="password"
          label={labels.newPasswordLabel}
          field="password"
          value={newPassword}
          onChange={setNewPassword}
          autoComplete="new-password"
          hint={formatMessage(labels.passwordHint, { min: MIN_VAULT_PASSWORD_LENGTH })}
          required
        />
        <TextField type="password" label={labels.confirmLabel} field="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" required />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" icon="lock-open" busy={busy}>
            {busy ? labels.recovering : labels.recoverButton}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => switchMode('password')}>
            {labels.backToUnlock}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form className="space-y-4" onSubmit={handleUnlock}>
      <VaultHeading icon="lock">{labels.unlockTitle}</VaultHeading>
      <p className="text-sm text-fg-muted leading-relaxed">{labels.unlockText}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <input type="text" name="username" autoComplete="username" value={`vault:${userId}`} readOnly hidden />
      <TextField type="password" label={labels.passwordLabel} field="password" value={password} onChange={setPassword} autoComplete="current-password" required />
      <p className="text-2xs text-fg-faint">{labels.sessionHint}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" icon="lock-open" busy={busy}>
          {busy ? labels.unlocking : labels.unlockButton}
        </Button>
        {state.recoveryVault && (
          <Button type="button" variant="ghost" size="sm" onClick={() => switchMode('seed')}>
            {labels.forgotPassword}
          </Button>
        )}
        {footer}
      </div>
    </form>
  );
}
