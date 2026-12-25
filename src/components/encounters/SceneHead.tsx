/**
 * Head of a card that asks a DM role something about a pursuit (plan
 * 20261221/05, phase 4, release 2): symbol, question and what it is about.
 */
import type { ReactNode } from 'react';
import Icon, { type IconName } from '../base/Icon';

export default function SceneHead({ id, icon, title, note, children }: { id: string; icon: IconName; title: string; note: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-line-accent bg-accent/10 text-xl text-gold" aria-hidden="true">
        <Icon name={icon} />
      </span>
      <div className="min-w-48 flex-1">
        <h3 id={id} className="font-serif text-lg font-semibold text-heading">
          {title}
        </h3>
        <p className="text-sm text-fg-secondary">{note}</p>
      </div>
      {children}
    </div>
  );
}
