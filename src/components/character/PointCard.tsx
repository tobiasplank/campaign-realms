/**
 * An open point of a sheet as a card: one line that says what is the matter,
 * the sentence behind it, then the question and its button. A sheet and
 * a DM's proposal on it show the same card.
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
    <section className="realm-surface space-y-4 p-5" aria-labelledby={id}>
      <div className="space-y-2">
        <h2 id={id} className="flex items-start gap-3 font-serif text-xl leading-tight font-medium text-heading">
          <Icon name={settled ? 'check-circle' : 'alert-circle'} className="mt-0.5 shrink-0 text-gold" />
          {title}
        </h2>
        {text && <p className="text-sm text-fg-secondary">{text}</p>}
      </div>
      {children}
    </section>
  );
}
