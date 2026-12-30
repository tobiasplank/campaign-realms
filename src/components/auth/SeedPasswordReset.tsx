/**
 * Login password reset with the recovery seed (see
 * src/lib/auth/seedResetClient.ts): first the words, then the new password.
 * The seed opens the vault in the browser; afterwards the vault stays
 * unlocked, so the user lands directly on the dashboard.
 */
import '../../styles/auth.css';
import { useState, type SubmitEvent } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import CodeField from '../base/CodeField';
import TextField from '../base/TextField';
import StepTitle from './StepTitle';
import WordsField, { NO_WORDS } from './WordsField';
import type { TranslationDictionary } from '../../i18n/en';
import { fieldText } from '../../lib/ui/fieldText';
import { formatMessage } from '../../lib/ui/format';
import { leadSentence } from '../../lib/ui/leadSentence';
import { adoptRecoveredKeys } from '../../lib/crypto/identity';
import { afterLoginPath } from '../../lib/auth/vaultOnboarding';
import { PASSWORD_MIN_LENGTH, validateNewPassword } from '../../lib/auth/passwordReset';
import { completeSeedReset, prepareSeedReset, SeedResetError, type PreparedSeedReset } from '../../lib/auth/seedResetClient';

interface SeedPasswordResetProps {
  labels: TranslationDictionary['auth']['seedReset'];
  errors: TranslationDictionary['auth']['errors'];
  words: TranslationDictionary['identity']['words'];
  codeLabels: Pick<TranslationDictionary['auth'], 'codeField' | 'mfaChallenge'>;
}

/** Errors that stand below their field */
const FIELD_OF: Readonly<Record<string, 'words' | 'password' | 'confirm'>> = { wrongSeed: 'words', passwordMinLengthError: 'password', samePassword: 'password', passwordMismatchError: 'confirm' };

export default function SeedPasswordReset({ labels, errors, words: wordLabels, codeLabels }: SeedPasswordResetProps) {
  const [identifier, setIdentifier] = useState('');
  const [words, setWords] = useState<readonly string[]>(NO_WORDS);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);
  const [prepared, setPrepared] = useState<PreparedSeedReset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messageFor = (code: string): string => (errors as Record<string, string>)[code] ?? errors.unknownError;
  const below = (field: 'words' | 'password' | 'confirm') => (error && FIELD_OF[error] === field ? messageFor(error) : null);
  const above = error && !FIELD_OF[error] ? leadSentence(messageFor(error)) : null;
  const note = above && (
    <Alert tone="warning" title={above.title}>
      {above.text}
    </Alert>
  );
  const codeOf = (err: unknown) => (err instanceof SeedResetError ? err.code : 'serverError');

  const check = async (event: SubmitEvent) => {
    event.preventDefault();
    // Read now: the form may be gone after the first wait
    const name = fieldText(event.currentTarget, 'identifier');
    setBusy(true);
    setError(null);
    try {
      setPrepared(await prepareSeedReset(name, words.join(' ')));
    } catch (err) {
      setError(codeOf(err));
    }
    setBusy(false);
  };

  const save = async (event: SubmitEvent, ready: PreparedSeedReset) => {
    event.preventDefault();
    const form = event.currentTarget;
    const chosen = fieldText(form, 'password');
    const repeated = fieldText(form, 'confirm');
    const factor = needsMfa ? fieldText(form, 'code') : undefined;
    const invalid = validateNewPassword(chosen, repeated);
    if (invalid) return setError(invalid);
    setBusy(true);
    setError(null);
    try {
      await completeSeedReset(ready, chosen, repeated, factor);
      const unlocked = await adoptRecoveredKeys(ready.userId, ready.privateKeys);
      window.location.href = unlocked ? '/dashboard' : afterLoginPath('/dashboard');
    } catch (err) {
      const code = codeOf(err);
      if (code === 'mfaRequired') setNeedsMfa(true);
      else {
        setError(code);
        // An expired or exhausted check needs a fresh one: back to the words, which still stand there
        if (code !== 'mfaInvalid' && code !== 'samePassword') setPrepared(null);
      }
      setBusy(false);
    }
  };

  if (prepared) {
    return (
      <form className="space-y-4" onSubmit={(event) => void save(event, prepared)}>
        <div>
          <StepTitle as="h2" focus>
            {labels.passwordTitle}
          </StepTitle>
          <p className="realm-auth__lead">{labels.passwordText}</p>
        </div>
        <input type="text" name="username" autoComplete="username" value={identifier} readOnly hidden />
        <TextField
          type="password"
          label={labels.passwordLabel}
          field="password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          hint={formatMessage(labels.passwordHint, { min: PASSWORD_MIN_LENGTH })}
          error={below('password')}
          required
        />
        <TextField type="password" label={labels.confirmLabel} field="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" error={below('confirm')} required />
        {needsMfa && (
          <>
            <Alert tone="info">{labels.mfaNotice}</Alert>
            <CodeField field="code" labels={codeLabels} hint={labels.mfaHint} />
          </>
        )}
        {note}
        <div className="realm-auth__ways">
          <Button type="submit" variant="primary" busy={busy}>
            {busy ? labels.submitting : labels.submitButton}
          </Button>
        </div>
        <p className="realm-auth__note">{labels.vaultHint}</p>
      </form>
    );
  }

  return (
    <form className="space-y-4" onSubmit={(event) => void check(event)}>
      <p className="text-fg-secondary">{labels.subtitle}</p>
      <TextField label={labels.identifierLabel} field="identifier" value={identifier} onChange={setIdentifier} autoComplete="username" required />
      <WordsField
        labels={wordLabels}
        words={words}
        onChange={(next) => {
          setWords(next);
          setError(null);
        }}
        error={below('words')}
      />
      {note}
      <div className="realm-auth__ways">
        <Button type="submit" variant="primary" busy={busy}>
          {busy ? labels.submitting : labels.check}
        </Button>
      </div>
    </form>
  );
}
