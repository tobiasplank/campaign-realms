/**
 * Third step of the registration (/onboarding/code) and the page for accounts
 * that must have an app (/onboarding/mfa): codes from an app or by mail. By mail nothing has to be set up, the app is connected right here and
 * its recovery codes are shown once. Both ways lead on to the vault.
 */
import '../../styles/auth.css';
import '../../styles/words.css';
import { useEffect, useState, type SubmitEvent } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import CodeField from '../base/CodeField';
import OptionCard from '../base/OptionCard';
import PaperList from './PaperList';
import StepTitle from './StepTitle';
import type { TranslationDictionary } from '../../i18n/en';
import { groupedKey, requestAppKey, sendFirstAppCode, type AppKey } from '../../lib/auth/connectApp';
import { recoveryCodesText, saveRecoveryCodes, type RecoveryCodeTexts } from '../../lib/auth/recoveryCodeText';
import { cleanCode } from '../../lib/ui/codeShapes';
import { fieldText } from '../../lib/ui/fieldText';
import { leadSentence } from '../../lib/ui/leadSentence';
import { showToast } from '../../lib/ui/toast';

interface CodeChoiceProps {
  /** `start`: the button where the app is the only way (/onboarding/mfa) */
  labels: TranslationDictionary['auth']['codeChoice'] & { start?: string };
  codeLabels: Pick<TranslationDictionary['auth'], 'codeField' | 'mfaChallenge'>;
  /** Shared with the settings, where an app can be connected later */
  shared: Required<RecoveryCodeTexts> & Record<'keyCopied' | 'codesCopied' | 'copyFailed' | 'qrAlt' | 'startFailed' | 'codeFormat' | 'codeWrong' | 'offline', string>;
  /** The platform asks every account for an app */
  appOnly: boolean;
  /** The next step */
  next: string;
}

type View = { step: 'choose' } | { step: 'connect'; key: AppKey } | { step: 'codes'; codes: string[] };

export default function CodeChoice({ labels, codeLabels, shared, appOnly, next }: CodeChoiceProps) {
  const [view, setView] = useState<View>({ step: 'choose' });
  const [way, setWay] = useState<'app' | 'mail'>('app');
  const [moved, setMoved] = useState(false);
  const [kept, setKept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The codes are gone with the page, so leaving it asks first
  const unkept = view.step === 'codes' && !kept;
  useEffect(() => {
    if (!unkept) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unkept]);

  const show = (step: View) => {
    setMoved(true);
    setError(null);
    setView(step);
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      console.error('[mfa] The request failed:', err);
      setError(shared.offline);
    }
    setBusy(false);
  };

  const choose = (event: SubmitEvent) => {
    event.preventDefault();
    if (way === 'mail' && !appOnly) return window.location.assign(next);
    void run(async () => {
      const answer = await requestAppKey();
      if ('key' in answer) return show({ step: 'connect', key: answer.key });
      // Too long since the link in the mail: the code page asks once and comes back here
      if (answer.needsCode) return window.location.assign(`/login/mfa?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      setError(answer.problem ?? shared.startFailed);
    });
  };

  const connect = (event: SubmitEvent, { factorId }: AppKey) => {
    event.preventDefault();
    const code = cleanCode('app', fieldText(event.currentTarget, 'code'));
    if (code.length !== 6) return setError(shared.codeFormat);
    void run(async () => {
      const answer = await sendFirstAppCode(factorId, code);
      if (!answer.on) return setError(answer.problem ?? shared.codeWrong);
      if (answer.recoveryCodes?.length) return show({ step: 'codes', codes: answer.recoveryCodes });
      window.location.assign(next);
    });
  };

  const copy = (text: string, done: string) =>
    navigator.clipboard
      .writeText(text)
      .then(() => showToast(done))
      .catch(() => showToast(shared.copyFailed, 'warning'));

  const note = error && (
    <Alert tone="warning" title={leadSentence(error).title} className="mt-4">
      {leadSentence(error).text}
    </Alert>
  );

  if (view.step === 'connect') {
    const { key } = view;
    return (
      <form onSubmit={(event) => connect(event, key)}>
        <StepTitle focus={moved}>{labels.connectTitle}</StepTitle>
        <p className="realm-auth__lead">{labels.connectText}</p>
        <img src={key.qrCode} alt={shared.qrAlt} width={192} height={192} className="mx-auto my-4 h-48 w-48 rounded-lg bg-qr p-2" />
        <div className="realm-surface mb-4 flex flex-wrap items-center justify-between gap-x-3 px-4 py-3">
          <div className="min-w-0 basis-44 grow">
            <p className="text-2xs text-fg-secondary">{labels.keyLabel}</p>
            <code className="break-words font-mono text-sm select-all">{groupedKey(key.secret)}</code>
          </div>
          {/* The spaces only help reading */}
          <Button variant="ghost" size="sm" icon="copy" className="shrink-0" onClick={() => void copy(key.secret, shared.keyCopied)}>
            {labels.copyKey}
          </Button>
        </div>
        <CodeField field="code" labels={codeLabels} recovery={false} />
        {note}
        <div className="realm-auth__ways">
          <Button type="submit" variant="primary" busy={busy}>
            {busy ? labels.connecting : labels.connect}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => show({ step: 'choose' })}>
            {labels.back}
          </Button>
        </div>
      </form>
    );
  }

  if (view.step === 'codes') {
    const { codes } = view;
    return (
      <div>
        <StepTitle focus={moved}>{labels.codesTitle}</StepTitle>
        <p className="realm-auth__lead">{labels.codesText}</p>
        <PaperList entries={codes} label={labels.codesTitle} />
        <div className="realm-paper-ways">
          <Button variant="ghost" icon="copy" onClick={() => void copy(recoveryCodesText(codes, shared), shared.codesCopied)}>
            {labels.copyCodes}
          </Button>
          <Button variant="ghost" icon="download" onClick={() => saveRecoveryCodes(codes, shared)}>
            {labels.saveCodes}
          </Button>
        </div>
        <Checkbox checked={kept} onChange={setKept} label={labels.kept} />
        <div className="realm-auth__ways">
          <Button variant="primary" disabled={!kept} onClick={() => window.location.assign(next)}>
            {labels.continue}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={choose}>
      <StepTitle focus={moved}>{labels.title}</StepTitle>
      <p className="realm-auth__lead">{labels.intro}</p>
      <div role="radiogroup" aria-label={labels.title} className="realm-auth__choice realm-surface realm-list-rule mt-5">
        <OptionCard title={labels.app} badge={labels.recommended} description={labels.appText} checked={way === 'app'} onSelect={() => setWay('app')} />
        <OptionCard title={labels.mail} description={labels.mailText} hint={appOnly ? labels.mailOff : undefined} checked={way === 'mail'} disabled={appOnly} onSelect={() => setWay('mail')} />
      </div>
      {note}
      <div className="realm-auth__ways">
        <Button type="submit" variant="primary" busy={busy}>
          {labels.start ?? labels.continue}
        </Button>
      </div>
      {!labels.start && <p className="realm-auth__note">{labels.later}</p>}
    </form>
  );
}
