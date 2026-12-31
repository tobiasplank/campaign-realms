/**
 * One faction or side of an encounter that is planned (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1): its name
 * with what can be done, and who fights in it as painted rows.
 */
import type { ReactNode } from 'react';
import '../../styles/fight.css';

interface ParticipantGroupProps {
  title: string;
  /** The faction's sign before its name */
  sign?: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  /** Said while nobody stands here */
  nobody: string;
  /** The rows (ParticipantTile.tsx) */
  children: ReactNode[];
}

export default function ParticipantGroup({ title, sign, hint, actions, nobody, children }: ParticipantGroupProps) {
  return (
    <section className="realm-participant-group" aria-label={title}>
      <header className="realm-participant-group__head">
        <span className="realm-participant-group__title min-w-0 flex-1">
          {sign}
          <h3 className="realm-fight-heading min-w-0">{title}</h3>
        </span>
        <span className="realm-participant-group__actions">{actions}</span>
      </header>
      {hint && <p className="realm-participant-group__hint">{hint}</p>}
      {children.length === 0 ? <p className="text-sm text-fg-secondary">{nobody}</p> : <ul className="realm-surface realm-list-rule realm-picture-rows realm-count-rows">{children}</ul>}
    </section>
  );
}
