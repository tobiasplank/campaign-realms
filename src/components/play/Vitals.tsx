/** Small parts for the values of a sheet: a number that edits in place. */
import { useState } from 'react';
import '../../styles/play.css';
import '../../styles/sheet.css';

/** A number that edits in place: applies while typing, arrows step it */
export function InlineNumber({
  value,
  limit,
  onChange,
  disabled = false,
  label,
  className,
}: {
  value: number;
  limit: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  label: string;
  className?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const apply = (next: number) => onChange(Math.min(limit, Math.max(0, next)));
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={4}
      disabled={disabled}
      aria-label={label}
      className={className}
      style={{ width: `${Math.max((text ?? String(value)).length, 1) + 0.4}ch` }}
      value={text ?? String(value)}
      onFocus={(event) => {
        setText(String(value));
        event.target.select();
      }}
      onChange={(event) => {
        const next = event.target.value.replace(/[^0-9]/g, '');
        setText(next);
        if (next !== '') apply(Number(next));
      }}
      onBlur={() => setText(null)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
        else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const next = Math.min(limit, Math.max(0, value + (event.key === 'ArrowUp' ? 1 : -1)));
          setText(String(next));
          apply(next);
        }
      }}
    />
  );
}
