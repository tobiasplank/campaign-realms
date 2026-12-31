/** Connects an app in the settings, also in place of the one before */
import '../../styles/settings.css';
import { useState } from 'react';
import CodeNote from '../auth/CodeNote';
import ConnectApp from '../auth/ConnectApp';
import KeptCodes from '../auth/KeptCodes';
import Button from '../base/Button';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/settings';
import { goForCode } from '../../lib/auth/askFreshCode';
import type { CodeChoiceLabels, CodeChoiceTexts } from '../../lib/auth/codeChoiceTexts';
import { requestAppKey, type AppKey } from '../../lib/auth/connectApp';
import { thisAddress, wayBack } from '../../lib/ui/settingsWays';
import { queueToast } from '../../lib/ui/toast';

interface AppSetupProps extends CodeChoiceTexts {
  lang: Locale;
  labels: CodeChoiceLabels;
}

export default function AppSetup({ lang, labels, codeLabels, shared }: AppSetupProps) {
  const t = getTranslations(lang).settings.app;
  const [view, setView] = useState<{ key: AppKey } | { codes: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const answer = await requestAppKey();
      if ('key' in answer) setView(answer);
      else if (answer.needsCode) return goForCode(thisAddress());
      else setError(answer.problem ?? shared.startFailed);
    } catch (err) {
      console.error('[mfa] The request failed:', err instanceof Error ? err.name : 'unknown');
      setError(shared.offline);
    }
    setBusy(false);
  };
  const done = () => {
    queueToast(t.connected);
    window.location.assign(wayBack(new URLSearchParams(window.location.search), '/settings/sign-in', 'app'));
  };

  if (view && 'key' in view) return <ConnectApp appKey={view.key} labels={labels} codeLabels={codeLabels} shared={shared} part onConnected={(codes) => (codes?.length ? setView({ codes }) : done())} onBack={() => setView(null)} />;
  if (view) return <KeptCodes codes={view.codes} labels={{ ...labels, continue: t.done }} shared={shared} part onDone={done} />;
  return (
    <div>
      <CodeNote text={error} />
      <div className="realm-settings__ways">
        <Button variant="primary" busy={busy} onClick={() => void start()}>
          {t.start}
        </Button>
      </div>
    </div>
  );
}
