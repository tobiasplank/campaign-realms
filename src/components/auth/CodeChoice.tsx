/**
 * Third step of the registration (/onboarding/code) and the page for accounts
 * that must have an app (/onboarding/mfa): codes from an app or by mail. By mail nothing has to be set up, the app is connected right here and
 * its recovery codes are shown once. Both ways lead on to the vault.
 */
import '../../styles/auth.css';
import { useState, type SubmitEvent } from 'react';
import Button from '../base/Button';
import OptionCard from '../base/OptionCard';
import CodeNote from './CodeNote';
import ConnectApp from './ConnectApp';
import KeptCodes from './KeptCodes';
import StepTitle from './StepTitle';
import { goForCode } from '../../lib/auth/askFreshCode';
import type { CodeChoiceLabels, CodeChoiceTexts } from '../../lib/auth/codeChoiceTexts';
import { requestAppKey, type AppKey } from '../../lib/auth/connectApp';

interface CodeChoiceProps extends CodeChoiceTexts {
  /** `start`: the button where the app is the only way (/onboarding/mfa) */
  labels: CodeChoiceLabels & { start?: string };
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = (step: View) => {
    setMoved(true);
    setError(null);
    setView(step);
  };

  const choose = async (event: SubmitEvent) => {
    event.preventDefault();
    if (way === 'mail' && !appOnly) return window.location.assign(next);
    setBusy(true);
    setError(null);
    try {
      const answer = await requestAppKey();
      if ('key' in answer) show({ step: 'connect', key: answer.key });
      // Too long since the link in the mail: the code page asks once and comes back here
      else if (answer.needsCode) return goForCode(window.location.pathname + window.location.search);
      else setError(answer.problem ?? shared.startFailed);
    } catch (err) {
      console.error('[mfa] The request failed:', err instanceof Error ? err.name : 'unknown');
      setError(shared.offline);
    }
    setBusy(false);
  };

  const texts = { labels, codeLabels, shared };
  if (view.step === 'connect')
    return <ConnectApp appKey={view.key} {...texts} onConnected={(codes) => (codes?.length ? show({ step: 'codes', codes }) : window.location.assign(next))} onBack={() => show({ step: 'choose' })} />;
  if (view.step === 'codes') return <KeptCodes codes={view.codes} labels={labels} shared={shared} onDone={() => window.location.assign(next)} />;

  return (
    <form onSubmit={(event) => void choose(event)}>
      <StepTitle focus={moved}>{labels.title}</StepTitle>
      <p className="realm-auth__lead">{labels.intro}</p>
      <div role="radiogroup" aria-label={labels.title} className="realm-auth__choice realm-surface realm-list-rule mt-5">
        <OptionCard title={labels.app} badge={labels.recommended} description={labels.appText} checked={way === 'app'} onSelect={() => setWay('app')} />
        <OptionCard title={labels.mail} description={labels.mailText} hint={appOnly ? labels.mailOff : undefined} checked={way === 'mail'} disabled={appOnly} onSelect={() => setWay('mail')} />
      </div>
      <CodeNote text={error} />
      <div className="realm-auth__ways">
        <Button type="submit" variant="primary" busy={busy}>
          {labels.start ?? labels.continue}
        </Button>
      </div>
      {!labels.start && <p className="realm-auth__note">{labels.later}</p>}
    </form>
  );
}
