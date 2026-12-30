/** A new vault password for the open vault; everything stays in the browser (changeVaultPassword) */
import '../../styles/settings.css';
import { useState, type SubmitEvent } from 'react';
import NewPassword, { type NewPasswordLabels } from '../auth/NewPassword';
import Alert from '../base/Alert';
import Button from '../base/Button';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/identity';
import '../../i18n/parts/settings';
import type { AboutMember } from '../../lib/auth/passwordRules';
import { IdentityError, type Identity } from '../../lib/crypto/identity';
import { changeVaultPassword } from '../../lib/crypto/vaultActions';
import { fieldText } from '../../lib/ui/fieldText';

interface VaultPasswordFormProps {
  lang: Locale;
  identity: Identity;
  labels: NewPasswordLabels;
  about: AboutMember;
  onSaved: () => void;
  onCancel: () => void;
  /** The code ran out while the form was open */
  onCodeNeeded: () => void;
}

export default function VaultPasswordForm({ lang, identity, labels, about, onSaved, onCancel, onCodeNeeded }: VaultPasswordFormProps) {
  const { settings, identity: words, ui } = getTranslations(lang);
  const t = settings.vault;
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ of?: 'current' | 'next'; text: string } | null>(null);

  /** What was wrong about the old text says nothing about the new one */
  const type = (value: string) => {
    setCurrent(value);
    if (problem?.of === 'current') setProblem(null);
  };

  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    const next = fieldText(event.currentTarget, 'password');
    setBusy(true);
    setProblem(null);
    try {
      await changeVaultPassword(identity, current, next);
      return onSaved();
    } catch (err) {
      const code = err instanceof IdentityError ? err.code : 'request-failed';
      if (code === 'code-needed') return onCodeNeeded();
      console.error('[vault] Changing the password failed:', code);
      if (code === 'wrong-password') setProblem({ of: 'current', text: words.wrongPassword });
      else if (code === 'password-used') setProblem({ of: 'next', text: words.passwordUsed });
      else setProblem({ text: code === 'device-unable' ? words.deviceUnable : code === 'no-password-vault' ? words.noPasswordVault : t.passwordFailed });
    }
    setBusy(false);
  };

  return (
    <form className="space-y-4" onSubmit={(event) => void save(event)}>
      {/* Password managers keep the vault password apart from the login */}
      <input type="text" name="username" autoComplete="username" value={`vault:${identity.userId}`} readOnly hidden />
      <TextField type="password" label={t.passwordCurrent} value={current} onChange={type} autoComplete="current-password" error={problem?.of === 'current' ? problem.text : null} required />
      <NewPassword kind="vault" replaces labels={labels} passwordLabel={t.passwordNew} confirmLabel={t.passwordRepeat} about={about} error={problem?.of === 'next' ? problem.text : null} wasUsed={problem?.of === 'next'} />
      <p className="text-xs text-fg-secondary">{t.passwordNote}</p>
      {problem && !problem.of && <Alert tone="warning">{problem.text}</Alert>}
      <div className="realm-settings__ways">
        <Button type="submit" variant="primary" busy={busy}>
          {busy ? t.passwordSaving : t.passwordChange}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          {ui.cancel}
        </Button>
      </div>
    </form>
  );
}
