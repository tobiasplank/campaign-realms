/**
 * How the account gets its code when signing in: from an app or by mail. The
 * app is connected on a page of its own (AppSetup.tsx); taking it off asks for
 * a code of the app first and then for the password (api/auth/mfa/unenroll.ts).
 */
import '../../styles/settings.css';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import OptionCard from '../base/OptionCard';
import TextField from '../base/TextField';
import When from './When';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/settings';
import { readAnswer } from '../../lib/api/client';
import { apiFetch } from '../../lib/api/request';
import { askFreshCode, goForCode } from '../../lib/auth/askFreshCode';
import { formatMessage } from '../../lib/ui/format';
import { ServerMessageError, shownMessage } from '../../lib/ui/serverMessage';
import { queueToast, showToast } from '../../lib/ui/toast';

const HERE = '/settings/sign-in';
/** Back from the code page: the question opens by itself */
const ASKING = `${HERE}?next=mail`;
const SETUP = '/settings/app';

interface CodeWaysProps {
  lang: Locale;
  userId: string;
  email: string;
  /** Since when the app counts; null without one */
  appSince: string | null;
  /** Unused recovery codes; null when they can't be counted */
  codes: { left: number; all: number } | null;
  /** The platform asks every account for an app; the text says so */
  mailOff?: string;
  asking: boolean;
  now: string;
}

export default function CodeWays({ lang, userId, email, appSince, codes, mailOff, asking, now }: CodeWaysProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.settings.signIn;
  const [removing, setRemoving] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async () => {
    setBusy(true);
    try {
      if (!(await askFreshCode(userId, ASKING))) return;
      setRemoving(true);
    } catch (err) {
      showToast(shownMessage(err, t.removeFailed), 'danger');
    }
    setBusy(false);
  };
  const asked = useRef(false);
  useEffect(() => {
    if (!asking || !appSince || asked.current) return;
    asked.current = true;
    void ask();
  });

  const close = () => {
    setRemoving(false);
    setPassword('');
    setError(null);
  };
  const remove = async (event: SubmitEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch('/api/auth/mfa/unenroll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
      const answer = await readAnswer(response);
      if (answer.text('code') === 'mfaRequired') return goForCode(ASKING);
      if (!response.ok) throw new ServerMessageError(answer.text('error') ?? '', response.status);
      queueToast(t.removed);
      return window.location.replace(HERE);
    } catch (err) {
      console.error('[mfa] Taking the app off failed:', err instanceof ServerMessageError ? err.status : 'unknown');
      setError(shownMessage(err, t.removeFailed));
    }
    setBusy(false);
  };

  const on = appSince !== null;
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label={t.code} className="realm-settings-choice realm-surface realm-list-rule">
        <OptionCard title={t.app} checked={on} onSelect={() => !on && window.location.assign(SETUP)}>
          <span className="block text-xs text-fg-secondary">
            {on ? <When at={appSince} now={now} words={(at, _, timeZone) => formatMessage(t.appOn, { date: new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone }).format(at) })} /> : t.appOff}
          </span>
        </OptionCard>
        <OptionCard title={t.mail} checked={!on} disabled={on && (busy || mailOff !== undefined)} hint={mailOff} onSelect={() => on && void ask()}>
          <span className="block text-xs text-fg-secondary [overflow-wrap:anywhere]">{formatMessage(t.mailTo, { email })}</span>
        </OptionCard>
      </div>
      {on && (
        <ul className="realm-surface realm-list-rule realm-settings-rows">
          <li>
            <span className="realm-settings-rows__words">
              {dictionary.settings.codes.title}
              {codes && <span className="realm-settings-rows__detail">{formatMessage(t.codesLeft, codes)}</span>}
            </span>
            <a href="/settings/codes" className="realm-btn realm-btn--ghost realm-btn--sm -mr-2.5">
              {t.codesNew}
            </a>
          </li>
          <li>
            <span className="realm-settings-rows__words">
              <a href={SETUP} className="after:absolute after:inset-0">
                {t.newApp}
              </a>
              <span className="realm-settings-rows__detail">{t.newAppHint}</span>
            </span>
            <Icon name="chevron-right" size="1.25rem" />
          </li>
        </ul>
      )}
      {on && mailOff === undefined && (
        <Button variant="danger" className="-ml-3" busy={busy && !removing} onClick={() => void ask()}>
          {t.removeApp}
        </Button>
      )}
      <Dialog open={removing} title={t.removeAppTitle} closeLabel={dictionary.ui.close} size="sm" onClose={close}>
        <form className="space-y-4" onSubmit={(event) => void remove(event)}>
          <p>{t.removeAppText}</p>
          <TextField type="password" label={t.removeAppPassword} value={password} onChange={setPassword} autoComplete="current-password" required />
          {error && <Alert tone="warning">{error}</Alert>}
          <div className="flex flex-col items-center gap-1 pt-2">
            <Button variant="primary" className="w-full max-w-80" onClick={close}>
              {dictionary.ui.cancel}
            </Button>
            <Button type="submit" variant="danger" busy={busy}>
              {t.removeApp}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
