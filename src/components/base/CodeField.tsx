/**
 * CodeField for islands: the code of an app, a recovery code or a mailed
 * code in single places over one real input. Same markup and behavior as CodeField.astro
 * (src/lib/ui/codeField.ts, which fills the places); `fieldText` reads it by `field`.
 */
import '../../styles/code-field.css';
import { Fragment, useEffect, useId, useRef } from 'react';
import { wireCodeField } from '../../lib/ui/codeField';
import Icon from './Icon';
import { CODE_GROUPS, type CodeShape } from '../../lib/ui/codeShapes';
import type { TranslationDictionary } from '../../i18n/en';

interface CodeFieldProps {
  field: string;
  labels: Pick<TranslationDictionary['auth'], 'codeField' | 'mfaChallenge'>;
  hint?: string;
  /** The code of the app, or the one from a mail */
  shape?: 'app' | 'mail';
  /** Beside the app's code also takes a recovery code, behind a switch below the field */
  recovery?: boolean;
}

export default function CodeField({ field, labels, hint, shape = 'app', recovery = shape === 'app' }: CodeFieldProps) {
  const shapes: readonly CodeShape[] = recovery ? [shape, 'recovery'] : [shape];
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => (root.current ? wireCodeField(root.current) : undefined), []);

  return (
    <div ref={root} className="space-y-1.5 w-full" data-code-field data-code-island data-shape={shape} data-paste-empty={labels.codeField.pasteEmpty} data-paste-failed={labels.codeField.pasteFailed}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="realm-field-label">
          <span data-code-for={shape}>{shape === 'mail' ? labels.mfaChallenge.mailLabel : labels.mfaChallenge.appLabel}</span>
          {recovery && (
            <span data-code-for="recovery" hidden>
              {labels.mfaChallenge.recoveryLabel}
            </span>
          )}
        </label>
        <button type="button" className="realm-code-paste" data-code-paste hidden>
          {labels.codeField.paste}
        </button>
      </div>
      <div className="realm-code">
        <input
          type="text"
          id={id}
          className="realm-code__input"
          data-code-input
          data-field={field}
          required
          autoComplete="one-time-code"
          inputMode={shape === 'app' ? 'numeric' : 'text'}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        {shapes.map((item) => (
          <span key={item} className="realm-code__places" data-code-places={item} data-code-for={item} hidden={item !== shape} aria-hidden="true">
            {CODE_GROUPS[item].map((size, group) => (
              <Fragment key={group}>
                {group > 0 && <span className="realm-code__dash">-</span>}
                {Array.from({ length: size }, (_, index) => (
                  <span key={index} className="realm-code__place" data-code-place />
                ))}
              </Fragment>
            ))}
          </span>
        ))}
      </div>
      <p className="realm-field-error" id={`${id}-error`} hidden>
        <Icon name="alert-circle" />
        <span />
      </p>
      {hint && (
        <p id={`${id}-hint`} className="text-2xs text-fg-muted">
          {hint}
        </p>
      )}
      {recovery && (
        <button type="button" className="realm-code-switch" data-code-switch>
          <span data-code-for="app">{labels.mfaChallenge.useRecoveryPrompt}</span>
          <span data-code-for="recovery" hidden>
            {labels.mfaChallenge.useTotpPrompt}
          </span>
        </button>
      )}
    </div>
  );
}
