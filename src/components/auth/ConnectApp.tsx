/** An app is connected: its picture or key, then the first code it shows. For the registration (CodeChoice.tsx) and the settings (AppSetup.tsx) */
import '../../styles/auth.css';
import { useState, type SubmitEvent } from 'react';
import CodeNote from './CodeNote';
import StepTitle from './StepTitle';
import Button from '../base/Button';
import CodeField from '../base/CodeField';
import type { CodeChoiceLabels, CodeChoiceTexts } from '../../lib/auth/codeChoiceTexts';
import { groupedKey, sendFirstAppCode, type AppKey } from '../../lib/auth/connectApp';
import { copyText } from '../../lib/ui/copyText';
import { cleanCode } from '../../lib/ui/codeShapes';
import { fieldText } from '../../lib/ui/fieldText';

interface ConnectAppProps extends CodeChoiceTexts {
  appKey: AppKey;
  labels: CodeChoiceLabels;
  /** Below a title of the page */
  part?: boolean;
  onConnected: (recoveryCodes: string[] | undefined) => void;
  onBack: () => void;
}

export default function ConnectApp({ appKey, labels, codeLabels, shared, part = false, onConnected, onBack }: ConnectAppProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async (event: SubmitEvent) => {
    event.preventDefault();
    const code = cleanCode('app', fieldText(event.currentTarget, 'code'));
    if (code.length !== 6) return setError(shared.codeFormat);
    setBusy(true);
    setError(null);
    try {
      const answer = await sendFirstAppCode(appKey.factorId, code);
      if (answer.on) return onConnected(answer.recoveryCodes);
      setError(answer.problem ?? shared.codeWrong);
    } catch (err) {
      console.error('[mfa] The request failed:', err instanceof Error ? err.name : 'unknown');
      setError(shared.offline);
    }
    setBusy(false);
  };

  return (
    <form onSubmit={(event) => void connect(event)}>
      <StepTitle focus as={part ? 'h2' : 'h1'}>{labels.connectTitle}</StepTitle>
      <p className="realm-auth__lead">{labels.connectText}</p>
      <img src={appKey.qrCode} alt={shared.qrAlt} width={192} height={192} className="mx-auto my-4 h-48 w-48 rounded-lg bg-qr p-2" />
      <div className="realm-surface mb-4 flex flex-wrap items-center justify-between gap-x-3 px-4 py-3">
        <div className="min-w-0 basis-44 grow">
          <p className="text-2xs text-fg-secondary">{labels.keyLabel}</p>
          <code className="break-words font-mono text-sm select-all">{groupedKey(appKey.secret)}</code>
        </div>
        {/* The spaces only help reading */}
        <Button variant="ghost" size="sm" icon="copy" className="shrink-0" onClick={() => copyText(appKey.secret, shared.keyCopied, shared.copyFailed)}>
          {labels.copyKey}
        </Button>
      </div>
      <CodeField field="code" labels={codeLabels} recovery={false} />
      <CodeNote text={error} />
      <div className="realm-auth__ways">
        <Button type="submit" variant="primary" busy={busy}>
          {busy ? labels.connecting : labels.connect}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onBack}>
          {labels.back}
        </Button>
      </div>
    </form>
  );
}
