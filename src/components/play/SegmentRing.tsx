/**
 * SegmentRing: a ring with one segment per use (spell slots, limited uses);
 * spent segments turn grey. The number in the middle is a field like the
 * hit points: click it, type how many are left and confirm with Enter or by
 * leaving it (Escape restores). Styled by .realm-slot in global.css.
 */
import { useState, type CSSProperties } from 'react';
import { formatMessage } from '../../lib/ui/format';
import type { TranslationDictionary } from '../../i18n/en';
import '../../styles/play.css';

/** Above this many segments the gaps would swallow the ring, so it is drawn whole */
const SEGMENT_LIMIT = 12;

export default function SegmentRing({
  name,
  count,
  spent,
  onSpent,
  t,
  disabled = false,
}: {
  /** Accessible name (slot level or use) */
  name: string;
  count: number;
  spent: number;
  onSpent: (spent: number) => void;
  t: TranslationDictionary['characters']['play'];
  disabled?: boolean;
}) {
  const left = Math.max(0, count - spent);
  const [text, setText] = useState<string | null>(null);
  const style = {
    '--realm-slot-spent': `${Math.round((Math.min(spent, count) / Math.max(count, 1)) * 1000) / 10}%`,
    '--realm-slot-count': String(Math.max(count, 1)),
  } as CSSProperties;
  const classes = ['realm-slot', left === 0 && 'realm-slot--empty', (count === 1 || count > SEGMENT_LIMIT) && 'realm-slot--single', text !== null && 'realm-slot--editing']
    .filter(Boolean)
    .join(' ');
  const commit = () => {
    if (text === null) return;
    const value = Number.parseInt(text, 10);
    setText(null);
    if (Number.isInteger(value)) {
      const next = Math.min(count, Math.max(0, value));
      if (next !== left) onSpent(count - next);
    }
  };
  return (
    <label className={classes} style={style} title={formatMessage(t.segmentHint, { name })}>
      <span className="realm-slot__frame" aria-hidden="true" />
      <span className="realm-slot__face" aria-hidden="true" />
      <span className="realm-slot__label font-mono leading-none whitespace-nowrap">
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={3}
          disabled={disabled}
          className="realm-slot__input realm-slot__value text-xl font-bold"
          style={text === null ? { width: `${Math.max(String(left).length, 1)}ch` } : undefined}
          aria-label={formatMessage(t.segmentLeft, { name, left, count })}
          value={text ?? String(left)}
          onFocus={(event) => {
            setText(String(left));
            event.target.select();
          }}
          onChange={(event) => setText(event.target.value.replace(/\D/g, ''))}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            else if (event.key === 'Escape') {
              setText(null);
              event.currentTarget.blur();
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              const base = Number.parseInt(text ?? String(left), 10) || 0;
              setText(String(Math.min(count, Math.max(0, base + (event.key === 'ArrowUp' ? 1 : -1)))));
            }
          }}
        />
        <span className="text-2xs text-fg-muted" aria-hidden="true">/{count}</span>
      </span>
    </label>
  );
}
