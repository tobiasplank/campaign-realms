/** A value of a creature's sheet that rolls when the character is playable, plain text otherwise */
import type { ReactNode } from 'react';
import { formatMessage } from '../../../lib/ui/format';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

export default function RollButton({
  enabled,
  label,
  rollLabel,
  onRoll,
  muted = false,
  children,
}: {
  enabled: boolean;
  label: string;
  rollLabel: string;
  onRoll: () => void;
  muted?: boolean;
  children: ReactNode;
}) {
  const className = `realm-num text-base font-semibold px-1.5 rounded ${muted ? 'text-fg-secondary' : 'text-fg'}`;
  if (!enabled) return <span className={className} title={label}>{children}</span>;
  return (
    <button type="button" className={`realm-rollable ${className}`} title={label} aria-label={formatMessage(rollLabel, { label })} onClick={onRoll}>
      {children}
    </button>
  );
}
