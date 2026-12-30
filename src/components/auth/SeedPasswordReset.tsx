/**
 * Login password reset with the recovery seed (see
 * src/lib/auth/seedResetClient.ts). The seed opens the vault in the
 * browser; afterwards the vault stays unlocked, so the user lands directly
 * on the dashboard.
 */
import { useState, type SubmitEvent } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import CodeField from '../base/CodeField';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { fieldText } from '../../lib/ui/fieldText';
import { formatMessage } from '../../lib/ui/format';
import { adoptRecoveredKeys } from '../../lib/crypto/identity';
import { afterLoginPath } from '../../lib/auth/vaultOnboarding';
import { PASSWORD_MIN_LENGTH, validateNewPassword } from '../../lib/auth/passwordReset';
import { completeSeedReset, prepareSeedReset, SeedResetError, type PreparedSeedReset } from '../../lib/auth/seedResetClient';

type Labels = TranslationDictionary['auth']['seedReset'];
type ErrorLabels = TranslationDictionary['auth']['errors'];
type CodeLabels = Pick<TranslationDictionary['auth'], 'codeField' | 'mfaChallenge'>;

export default function SeedPasswordReset({ labels, errors, codeLabels }: { labels: Labels; errors: ErrorLabels; codeLabels: CodeLabels }) {
  const [identifier, setIdentifier] = useState('');
  const [mnemonic, setMnemonic] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);
  const [prepared, setPrepared] = useState<PreparedSeedReset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messageFor = (code: string): string => {
    if (code === 'passwordMinLengthError') return formatMessage(labels.passwordHint, { min: PASSWORD_MIN_LENGTH });
    return (errors as Record<string, string>)[code] ?? errors.unknownError;
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    // Read now: the form may be gone after the first wait
    const form = event.currentTarget;
    const chosen = fieldText(form, 'password');
    const repeated = fieldText(form, 'confirm');
    const factor = needsMfa ? fieldText(form, 'code') : undefined;
    const invalid = validateNewPassword(chosen, repeated);
    if (invalid) {
      setError(messageFor(invalid));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // A challenge lives five minutes; the MFA step reuses it
      const ready = prepared ?? (await prepareSeedReset(fieldText(form, 'identifier'), fieldText(form, 'seed')));
      setPrepared(ready);
      await completeSeedReset(ready, chosen, repeated, factor);
      const unlocked = await adoptRecoveredKeys(ready.userId, ready.privateKeys);
      window.location.href = unlocked ? '/dashboard' : afterLoginPath('/dashboard');
    } catch (err) {
      const code = err instanceof SeedResetError ? err.code : 'serverError';
      if (code === 'mfaRequired') {
        setNeedsMfa(true);
      } else {
        setError(messageFor(code));
        // Expired or exhausted challenges need a fresh one
        if (code !== 'mfaInvalid' && code !== 'samePassword') setPrepared(null);
      }
      setBusy(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={submit}>
      <p className="text-xs text-fg-muted leading-relaxed">{labels.subtitle}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <TextField
        label={labels.identifierLabel}
        field="identifier"
        value={identifier}
        onChange={(value) => {
          setIdentifier(value);
          setPrepared(null);
        }}
        autoComplete="username"
        disabled={needsMfa}
        required
      />
      <TextField
        label={labels.seedLabel}
        field="seed"
        value={mnemonic}
        onChange={(value) => {
          setMnemonic(value);
          setPrepared(null);
        }}
        rows={3}
        autoComplete="off"
        hint={labels.seedHint}
        disabled={needsMfa}
        required
      />
      <TextField
        type="password"
        label={labels.passwordLabel}
        field="password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        hint={formatMessage(labels.passwordHint, { min: PASSWORD_MIN_LENGTH })}
        required
      />
      <TextField type="password" label={labels.confirmLabel} field="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" required />
      {needsMfa && (
        <>
          <Alert tone="info">{labels.mfaNotice}</Alert>
          <CodeField field="code" labels={codeLabels} hint={labels.mfaHint} />
        </>
      )}
      <p className="text-2xs text-fg-muted leading-relaxed">{labels.vaultHint}</p>
      <Button type="submit" variant="primary" icon="key" busy={busy} fullWidth>
        {busy ? labels.submitting : labels.submitButton}
      </Button>
    </form>
  );
}
