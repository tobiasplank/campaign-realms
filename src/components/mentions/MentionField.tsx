/**
 * The mention text field for forms: loads the editor (TipTap, the largest
 * part of the writing pages) only for someone who writes (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8). Until then an empty field
 * of the same size stands in its place; with `waits` (comment boxes below a
 * text being read) until it is focused or its button pressed.
 */
import { useId, useState } from 'react';
import Button from '../base/Button';
import { later } from '../base/Later';
import type { EditorStart, MentionTextEditorProps } from './MentionTextEditor';
import { useMentions } from './mentions';
import '../../styles/writing.css';
import '../../i18n/parts/campaign';

const Editor = later(() => import('./MentionTextEditor'), { placeholder: FieldFrame });

/** The field without its editor, as `MentionTextEditor` draws it */
function FieldFrame({ onAsk, ...props }: MentionTextEditorProps & { onAsk?: (start: EditorStart) => void }) {
  const labels = useMentions()?.dictionary.mentions;
  const labelId = useId();
  return (
    <div className={`space-y-1.5 ${props.className ?? ''}`}>
      <div className="flex items-end justify-between gap-2">
        <span id={labelId} className={props.hideLabel ? 'sr-only' : 'block text-xs font-medium text-fg-secondary'}>
          {props.label}
        </span>
        <span className="flex flex-wrap gap-1">
          {props.secrets && (
            <Button type="button" size="sm" variant="ghost" icon="eye-off" onClick={() => onAsk?.('secret')}>
              {props.secrets.buttonLabel}
            </Button>
          )}
          {labels && (
            <Button type="button" size="sm" variant="ghost" icon="at-sign" onClick={() => onAsk?.('mention')} aria-expanded={false}>
              {labels.insert}
            </Button>
          )}
        </span>
      </div>
      <div className="rounded-lg border border-line bg-surface-sunken focus-within:border-line-strong">
        <div
          role="textbox"
          tabIndex={0}
          aria-multiline="true"
          aria-labelledby={labelId}
          aria-busy={!onAsk}
          onFocus={() => onAsk?.('write')}
          className={`realm-mention-editor cursor-text text-sm text-fg outline-none ${props.compact ? 'min-h-14' : 'min-h-32'}`}
        />
      </div>
      <div className="flex justify-between gap-2">
        {props.hint ? <p className="text-2xs text-fg-muted">{props.hint}</p> : <span />}
        {props.maxLength !== undefined && (
          <span className="text-2xs text-fg-faint">
            {props.value.length}/{props.maxLength}
          </span>
        )}
      </div>
    </div>
  );
}

export default function MentionField({ waits = false, ...props }: MentionTextEditorProps & { waits?: boolean }) {
  const [asked, setAsked] = useState<EditorStart>();
  if (waits && !asked && props.value === '') return <FieldFrame {...props} onAsk={setAsked} />;
  return <Editor {...props} startWith={asked} />;
}
