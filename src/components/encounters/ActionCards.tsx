/**
 * Cards of the action panel (S2; split from EncounterAttacks.tsx): a large
 * card per action like the sheet's tiles, grouped by what it uses of the turn.
 */
import type { ReactNode } from 'react';
import Icon, { type IconName } from '../base/Icon';
import '../../styles/fight.css';
import '../../styles/play.css';

interface ActionCardProps {
  icon: IconName;
  label: string;
  /** Its values, or why it can't be taken */
  detail: string | null;
  pressed: boolean;
  disabled: boolean;
  onClick: () => void;
}

/** Symbol, name and values of an action */
export function ActionCard({ icon, label, detail, pressed, disabled, onClick }: ActionCardProps) {
  return (
    <button type="button" className="realm-action-card" aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <span className="realm-action-card__icon">
        <Icon name={icon} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="break-words font-serif text-base font-semibold text-heading">{label}</span>
        {detail && <span className="text-xs text-fg-secondary">{detail}</span>}
      </span>
    </button>
  );
}

/** Cards grouped by what they use of the turn (S2); empty groups stay out */
export function CostSection({ label, cards }: { label: string; cards: ReactNode[] }) {
  return cards.length === 0 ? null : (
    <section className="space-y-1.5" aria-label={label}>
      <h4 className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{label}</h4>
      <div className="grid gap-2 @md:grid-cols-2 @3xl:grid-cols-3">{cards}</div>
    </section>
  );
}
