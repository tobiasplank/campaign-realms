/**
 * Head of a card that asks a DM role something about a pursuit (plan
 * 20261221/05, phase 4, release 2): picture, question and what it is about.
 */
import type { ReactNode } from 'react';
import '../../styles/fight.css';

export default function SceneHead({ id, picture, title, note }: { id: string; picture?: ReactNode; title: string; note: string }) {
  return (
    <div className="flex items-center gap-3">
      {picture}
      <div className="min-w-0 flex-1">
        <h3 id={id} className="realm-fight-heading">
          {title}
        </h3>
        <p className="text-2xs text-fg-secondary">{note}</p>
      </div>
    </div>
  );
}
