/** New recovery codes in place of the ones before (api/auth/mfa/codes.ts) */
import '../../styles/settings.css';
import { useState } from 'react';
import CodeNote from '../auth/CodeNote';
import KeptCodes from '../auth/KeptCodes';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/settings';
import { readAnswer } from '../../lib/api/client';
import { apiFetch } from '../../lib/api/request';
import { goForCode } from '../../lib/auth/askFreshCode';
import type { CodeChoiceLabels, CodeChoiceTexts } from '../../lib/auth/codeChoiceTexts';
import { thisAddress } from '../../lib/ui/settingsWays';
import { queueToast } from '../../lib/ui/toast';

export default function NewCodes({ lang, labels, shared }: { lang: Locale; labels: CodeChoiceLabels } & Pick<CodeChoiceTexts, 'shared'>) {
  const { codes: t, app } = getTranslations(lang).settings;
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch('/api/auth/mfa/codes', { method: 'POST' });
      const answer = await readAnswer(response);
      const made = answer.texts('recoveryCodes');
      if (response.ok && made?.length) return setCodes(made);
      if (answer.text('code') === 'mfaRequired') return goForCode(thisAddress());
      setError(answer.text('error') ?? t.failed);
    } catch (err) {
      console.error('[mfa] The request failed:', err instanceof Error ? err.name : 'unknown');
      setError(shared.offline);
    }
    setBusy(false);
  };

  if (codes)
    return (
      <KeptCodes
        codes={codes}
        labels={{ ...labels, continue: app.done }}
        shared={shared}
        untitled
        onDone={() => {
          queueToast(t.saved);
          window.location.assign('/settings/sign-in');
        }}
      />
    );
  return (
    <div className="space-y-4">
      <p>{t.intro}</p>
      <Alert tone="warning">{t.warning}</Alert>
      <CodeNote text={error} />
      <div className="realm-settings__ways">
        <Button variant="primary" busy={busy} onClick={() => void create()}>
          {t.create}
        </Button>
        <a href="/settings/sign-in" className="realm-btn realm-btn--ghost">
          {labels.back}
        </a>
      </div>
    </div>
  );
}
