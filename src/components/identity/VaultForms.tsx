/**
 * Building blocks of the vault flows, shared by the vault onboarding after
 * registration (/onboarding/vault) and the unlock step (/login/unlock). The
 * vault password is never asked for anywhere else (FB-1).
 */
import '../../styles/auth.css';
import '../../styles/words.css';
import { useEffect, useState, type SubmitEvent, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import TextField from '../base/TextField';
import PaperList from '../auth/PaperList';
import StepTitle from '../auth/StepTitle';
import WordsField, { NO_WORDS } from '../auth/WordsField';
import type { TranslationDictionary } from '../../i18n/en';
import { fieldText } from '../../lib/ui/fieldText';
import { formatMessage } from '../../lib/ui/format';
import { leadSentence } from '../../lib/ui/leadSentence';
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

/** What went wrong and the field it stands below; without one the form says it */
interface Problem {
  text: string;
  field?: 'password' | 'confirm' | 'words';
}

function problemOf(labels: IdentityLabels, err: unknown): Problem {
  const code = err instanceof IdentityError ? err.code : 'request-failed';
  switch (code) {
    case 'wrong-password':
      return { text: labels.wrongPassword, field: 'password' };
    case 'no-password-vault':
      return { text: labels.noPasswordVault };
    case 'wrong-seed':
      return { text: labels.wrongSeed, field: 'words' };
    case 'no-recovery-vault':
      return { text: labels.noRecoveryVault };
    case 'seed-outdated':
      return { text: labels.seedOutdated };
    case 'vault-exists':
      return { text: labels.vaultExists };
    case 'device-unable':
      return { text: labels.deviceUnable };
    default:
      return { text: labels.loadFailed };
  }
}

function newPasswordProblem(labels: IdentityLabels, password: string, confirm: string): Problem | null {
  if (password.length < MIN_VAULT_PASSWORD_LENGTH) return { text: formatMessage(labels.passwordTooShort, { min: MIN_VAULT_PASSWORD_LENGTH }), field: 'password' };
  if (password !== confirm) return { text: labels.passwordMismatch, field: 'confirm' };
  return null;
}

const below = (problem: Problem | null, field: Problem['field']) => (problem && problem.field === field ? problem.text : null);

function ProblemNote({ problem }: { problem: Problem | null }) {
  if (!problem || problem.field) return null;
  const { title, text } = leadSentence(problem.text);
  return (
    <Alert tone="warning" title={title}>
      {text}
    </Alert>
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
  const [problem, setProblem] = useState<Problem | null>(null);

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    const chosen = fieldText(event.currentTarget, 'password');
    const invalid = newPasswordProblem(labels, chosen, fieldText(event.currentTarget, 'confirm'));
    if (invalid) {
      setProblem(invalid);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const { identity, mnemonic } = await createIdentity(userId, chosen);
      onCreated(identity, mnemonic);
    } catch (err) {
      setProblem(problemOf(labels, err));
    } finally {
      setBusy(false);
      setPassword('');
      setConfirm('');
    }
  };

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <div>
        <StepTitle>{labels.createTitle}</StepTitle>
        <p className="realm-auth__lead">{labels.createText}</p>
      </div>
      <ProblemNote problem={problem} />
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
        error={below(problem, 'password')}
        required
      />
      <TextField type="password" label={labels.confirmLabel} field="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" error={below(problem, 'confirm')} required />
      <div className="realm-auth__ways">
        <Button type="submit" variant="primary" busy={busy}>
          {busy ? labels.creating : labels.createButton}
        </Button>
      </div>
      <p className="realm-auth__note">{labels.createNote}</p>
    </form>
  );
}

/**
 * Shows the recovery seed once; the user ticks that it is stored. `step`: the
 * last page of the registration, otherwise a part of the settings.
 */
export function VaultSeedPanel({
  mnemonic,
  labels,
  onDone,
  step = false,
}: {
  mnemonic: string;
  labels: IdentityLabels;
  onDone: () => void;
  step?: boolean;
}) {
  const [confirmed, setConfirmed] = useState(false);

  // The words are gone with the page, so leaving it asks first
  useEffect(() => {
    if (confirmed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [confirmed]);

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
    <div>
      {step ? <StepTitle focus>{labels.seedTitle}</StepTitle> : <h3 className="font-serif text-xl font-medium text-heading">{labels.seedTitle}</h3>}
      <p className="realm-auth__lead">{labels.seedText}</p>
      <PaperList entries={mnemonic.split(' ')} label={labels.words.label} />
      <div className="realm-paper-ways">
        <Button
          variant="ghost"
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
        <Button variant="ghost" icon="download" onClick={download}>
          {labels.seedDownload}
        </Button>
      </div>
      <Checkbox checked={confirmed} onChange={setConfirmed} label={labels.seedConfirmCheck} />
      <div className="realm-auth__ways">
        <Button variant="primary" disabled={!confirmed} onClick={onDone}>
          {step ? labels.seedStart : labels.continue}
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
  const [words, setWords] = useState<readonly string[]>(NO_WORDS);
  const [moved, setMoved] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const switchMode = (next: 'password' | 'seed') => {
    setMode(next);
    setMoved(true);
    setProblem(null);
  };

  const handleUnlock = async (event: SubmitEvent) => {
    event.preventDefault();
    const typed = fieldText(event.currentTarget, 'password');
    setBusy(true);
    setProblem(null);
    try {
      onUnlocked(await unlockIdentity(userId, typed, state));
    } catch (err) {
      setProblem(problemOf(labels, err));
    } finally {
      setBusy(false);
      setPassword('');
    }
  };

  const handleRecover = async (event: SubmitEvent) => {
    event.preventDefault();
    const chosen = fieldText(event.currentTarget, 'password');
    const invalid = newPasswordProblem(labels, chosen, fieldText(event.currentTarget, 'confirm'));
    if (invalid) {
      setProblem(invalid);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      onUnlocked(await recoverIdentityWithSeed(userId, words.join(' '), chosen, state));
    } catch (err) {
      setProblem(problemOf(labels, err));
    } finally {
      setBusy(false);
      setNewPassword('');
      setConfirm('');
    }
  };

  if (mode === 'seed') {
    return (
      <form className="space-y-4" onSubmit={handleRecover}>
        <div>
          <StepTitle focus={moved}>{labels.recoverTitle}</StepTitle>
          <p className="realm-auth__lead">{labels.recoverText}</p>
        </div>
        <ProblemNote problem={problem} />
        <input type="text" name="username" autoComplete="username" value={`vault:${userId}`} readOnly hidden />
        <WordsField
          labels={labels.words}
          words={words}
          onChange={(next) => {
            setWords(next);
            setProblem(null);
          }}
          error={below(problem, 'words')}
        />
        <TextField
          type="password"
          label={labels.newPasswordLabel}
          field="password"
          value={newPassword}
          onChange={setNewPassword}
          autoComplete="new-password"
          hint={formatMessage(labels.passwordHint, { min: MIN_VAULT_PASSWORD_LENGTH })}
          error={below(problem, 'password')}
          required
        />
        <TextField type="password" label={labels.confirmLabel} field="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" error={below(problem, 'confirm')} required />
        <div className="realm-auth__ways">
          <Button type="submit" variant="primary" busy={busy}>
            {busy ? labels.recovering : labels.recoverButton}
          </Button>
          <Button variant="ghost" onClick={() => switchMode('password')}>
            {labels.backToUnlock}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form className="space-y-4" onSubmit={handleUnlock}>
      <div>
        <StepTitle focus={moved}>{labels.unlockTitle}</StepTitle>
        <p className="realm-auth__lead">{labels.unlockText}</p>
      </div>
      <ProblemNote problem={problem} />
      <input type="text" name="username" autoComplete="username" value={`vault:${userId}`} readOnly hidden />
      <TextField type="password" label={labels.passwordLabel} field="password" value={password} onChange={setPassword} autoComplete="current-password" error={below(problem, 'password')} required />
      <div className="realm-auth__ways">
        <Button type="submit" variant="primary" busy={busy}>
          {busy ? labels.unlocking : labels.unlockButton}
        </Button>
        <p className="realm-auth__note mb-1 self-stretch">{labels.sessionHint}</p>
        {state.recoveryVault && (
          <Button variant="ghost" onClick={() => switchMode('seed')}>
            {labels.forgotPassword}
          </Button>
        )}
        {footer}
      </div>
    </form>
  );
}
