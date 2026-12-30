/**
 * CodeField for islands: the code of an app or a recovery code in single
 * places over one real input. Same markup and behavior as CodeField.astro
 * (src/lib/ui/codeField.ts, which fills the places); `fieldText` reads it by `field`.
 */
import '../../styles/code-field.css';
import { Fragment, useEffect, useId, useRef } from 'react';
import { wireCodeField } from '../../lib/ui/codeField';
import Icon from './Icon';
import { CODE_GROUPS } from '../../lib/ui/codeShapes';
import type { TranslationDictionary } from '../../i18n/en';

interface CodeFieldProps {
  field: string;
  labels: Pick<TranslationDictionary['auth'], 'codeField' | 'mfaChallenge'>;
  hint?: string;
  /** Also takes a recovery code, behind a switch below the field */
  recovery?: boolean;
}

export default function CodeField({ field, labels, hint, recovery = true }: CodeFieldProps) {
  const shapes = recovery ? (['app', 'recovery'] as const) : (['app'] as const);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => (root.current ? wireCodeField(root.current) : undefined), []);

  return (
    <div ref={root} className="space-y-1.5 w-full" data-code-field data-code-island data-shape="app" data-paste-empty={labels.codeField.pasteEmpty} data-paste-failed={labels.codeField.pasteFailed}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="realm-field-label">
          <span data-code-for="app">{labels.mfaChallenge.appLabel}</span>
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
          inputMode="numeric"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        {shapes.map((shape) => (
          <span key={shape} className="realm-code__places" data-code-places={shape} data-code-for={shape} hidden={shape !== 'app'} aria-hidden="true">
            {CODE_GROUPS[shape].map((size, group) => (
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
