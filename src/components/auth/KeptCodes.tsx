/** The recovery codes, shown once: after an app was connected (CodeChoice.tsx, AppSetup.tsx) and when new ones were made (NewCodes.tsx) */
import '../../styles/auth.css';
import '../../styles/words.css';
import { useEffect, useState } from 'react';
import PaperList from './PaperList';
import StepTitle from './StepTitle';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import type { CodeChoiceLabels, CodeChoiceTexts } from '../../lib/auth/codeChoiceTexts';
import { recoveryCodesText, saveRecoveryCodes } from '../../lib/auth/recoveryCodeText';
import { copyText } from '../../lib/ui/copyText';

interface KeptCodesProps extends Pick<CodeChoiceTexts, 'shared'> {
  codes: readonly string[];
  labels: CodeChoiceLabels;
  /** Below a title of the page */
  part?: boolean;
  /** The page's title says already what they are */
  untitled?: boolean;
  onDone: () => void;
}

export default function KeptCodes({ codes, labels, shared, part = false, untitled = false, onDone }: KeptCodesProps) {
  const [kept, setKept] = useState(false);

  // The codes are gone with the page, so leaving it asks first
  useEffect(() => {
    if (kept) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [kept]);

  return (
    <div>
      {!untitled && <StepTitle focus as={part ? 'h2' : 'h1'}>{labels.codesTitle}</StepTitle>}
      <p className="realm-auth__lead">{labels.codesText}</p>
      <PaperList entries={codes} label={labels.codesTitle} />
      <div className="realm-paper-ways">
        <Button variant="ghost" icon="copy" onClick={() => copyText(recoveryCodesText(codes, shared), shared.codesCopied, shared.copyFailed)}>
          {labels.copyCodes}
        </Button>
        <Button variant="ghost" icon="download" onClick={() => saveRecoveryCodes(codes, shared)}>
          {labels.saveCodes}
        </Button>
      </div>
      <Checkbox checked={kept} onChange={setKept} label={labels.kept} />
      <div className="realm-auth__ways">
        <Button variant="primary" disabled={!kept} onClick={onDone}>
          {labels.continue}
        </Button>
      </div>
    </div>
  );
}
