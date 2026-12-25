/**
 * The mention text field for forms: loads the editor (TipTap, the largest
 * part of the writing pages) only for someone who writes (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8). Until then a plain text
 * field of the same size stands in its place, and what is typed there goes
 * into the editor; with `waits` (comment boxes below a text being read) until
 * it is focused or its button pressed.
 */
import { useEffect, useId, useRef, useState } from 'react';
import Button from '../base/Button';
import { later } from '../base/Later';
import type { EditorStart, MentionTextEditorProps, TextRange } from './MentionTextEditor';
import { useMentions } from './mentions';
import { splitMentions } from '../../lib/mentions';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import '../../styles/writing.css';
import '../../i18n/parts/campaign';

interface FrameProps extends MentionTextEditorProps {
  /** The editor waits until the member asks for it */
  onAsk?: (start: EditorStart) => void;
  /** What is selected in the field or where the cursor stands, so the editor takes it over; 'end' while the text is not shown yet, null without a cursor */
  onHold?: (at: TextRange | 'end' | null) => void;
  /** The editor could not be loaded */
  onFailed?: () => void;
  failed?: boolean;
}

const Editor = later<FrameProps>(() => import('./MentionTextEditor'), { placeholder: FieldFrame, failed: (props) => props.onFailed?.() });

/** The field without its editor, as `MentionTextEditor` draws it */
function FieldFrame({ onAsk, onHold, onFailed: _onFailed, failed = false, ...props }: FrameProps) {
  const labels = useMentions()?.dictionary.mentions;
  const labelId = useId();
  // Only the editor draws mentions; a text with some is shown once it is there
  const plain = splitMentions(props.value).every((part) => !('ref' in part));
  const waiting = useDelayedFlag(!plain && !failed);
  // Someone who focused the field before keeps the cursor
  const field = useRef<HTMLTextAreaElement>(null);
  const hold = ({ selectionStart, selectionEnd }: HTMLTextAreaElement) => onHold?.(plain ? { from: selectionStart, to: selectionEnd } : 'end');
  const focusAtStart = useRef(props.startWith === 'write');
  useEffect(() => {
    if (focusAtStart.current) field.current?.focus();
  }, []);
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
        <textarea
          ref={field}
          aria-labelledby={labelId}
          aria-busy={!onAsk && !failed}
          readOnly={!plain}
          value={plain ? props.value : ''}
          placeholder={plain ? props.placeholder : failed ? labels?.textFailed : waiting ? labels?.textLoading : undefined}
          onChange={(event) => {
            // `select` comes only after the next key
            hold(event.target);
            if (props.typedIn) props.typedIn.current = event.target;
            props.onChange(event.target.value);
          }}
          onSelect={(event) => hold(event.currentTarget)}
          onFocus={(event) => {
            hold(event.currentTarget);
            onAsk?.('write');
          }}
          onBlur={() => onHold?.(null)}
          className={`realm-mention-editor realm-mention-editor--plain text-sm text-fg ${props.compact ? 'realm-mention-editor--compact' : ''}`}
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
  const [held, setHeld] = useState<TextRange | 'end' | null>(null);
  const [failed, setFailed] = useState(false);
  const typedIn = useRef<HTMLElement>(null);
  if (waits && !asked && props.value === '') return <FieldFrame {...props} typedIn={typedIn} onAsk={setAsked} onHold={setHeld} />;
  // Who went on to another field meanwhile keeps the cursor there
  const startWith = asked === 'mention' || asked === 'secret' ? asked : held !== null ? 'write' : undefined;
  return <Editor {...props} typedIn={typedIn} startWith={startWith} startAt={held === null || held === 'end' ? undefined : held} onHold={setHeld} failed={failed} onFailed={() => setFailed(true)} />;
}
