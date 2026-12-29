/**
 * An open point of a sheet as a card: one line that says what is the matter,
 * the sentence behind it, then the question and its button. The player's
 * sheet and the DM's page for one character show the same card.
 */
import { useId, type ReactNode } from 'react';
import Icon from '../base/Icon';

interface PointCardProps {
  title: string;
  /** Settled points look calm, open ones ask for something */
  settled?: boolean;
  text?: string;
  children?: ReactNode;
}

export default function PointCard({ title, settled = false, text, children }: PointCardProps) {
  const id = useId();
  return (
    <section className={`space-y-4 rounded-xl border realm-surface p-5 ${settled ? 'border-line-accent' : 'border-warning-line'}`} aria-labelledby={id}>
      <div className="space-y-2">
        <h2 id={id} className="flex items-start gap-2 font-serif text-lg font-bold text-heading">
          <Icon name={settled ? 'check-circle' : 'alert-circle'} className={`mt-1 shrink-0 ${settled ? 'text-success' : 'text-warning'}`} />
          {title}
        </h2>
        {text && <p className="text-sm text-fg-secondary">{text}</p>}
      </div>
      {children}
    </section>
  );
}
