/**
 * Cards of the action panel (S2; split from EncounterAttacks.tsx): a large
 * card per action like the sheet's tiles, grouped by what it uses of the turn.
 */
import type { ReactNode } from 'react';
import EntityAvatar from '../base/EntityAvatar';
import Icon, { type IconName } from '../base/Icon';
import InfoDot from '../character/sheet/InfoDot';
import type { ImageCrop } from '../../lib/images/crop';
import '../../styles/fight.css';
import '../../styles/play.css';

interface ActionCardProps {
  icon: IconName;
  /** Its own picture, shown instead of the symbol */
  picture?: { src: string; crop?: ImageCrop } | null;
  label: string;
  /** Its values, or why it can't be taken */
  detail: string | null;
  pressed: boolean;
  disabled: boolean;
  onClick: () => void;
  /** An "i" beside the card that opens its details without choosing it, also while it can't be taken */
  info?: { label: string; onOpen: () => void };
}

/** Symbol, name and values of an action */
export function ActionCard({ icon, picture, label, detail, pressed, disabled, onClick, info }: ActionCardProps) {
  const card = (
    <button type="button" className="realm-action-card" aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {picture ? (
        <EntityAvatar src={picture.src} crop={picture.crop} size="md" shape="square" fallback={icon} className="realm-action-card__icon" />
      ) : (
        <span className="realm-action-card__icon">
          <Icon name={icon} />
        </span>
      )}
      <span className="flex min-w-0 flex-col">
        <span className="break-words font-serif text-base font-semibold text-heading">{label}</span>
        {detail && <span className="text-xs text-fg-secondary">{detail}</span>}
      </span>
    </button>
  );
  return info ? (
    <div className="realm-info-host realm-action-info">
      {card}
      <InfoDot label={info.label} onClick={info.onOpen} />
    </div>
  ) : (
    card
  );
}

/** Cards grouped by what they use of the turn (S2); empty groups stay out */
export function CostSection({ label, note, cards }: { label: string; /** Said beside the heading, like the free slots of a spell level */ note?: string; cards: ReactNode[] }) {
  return cards.length === 0 ? null : (
    <section className="space-y-1.5" aria-label={label}>
      <h4 className="flex flex-wrap items-baseline gap-x-2 text-2xs font-semibold text-fg-muted">
        <span className="uppercase tracking-wider">{label}</span>
        {note && <span className="font-normal">{note}</span>}
      </h4>
      <div className="grid gap-2 @md:grid-cols-2 @3xl:grid-cols-3">{cards}</div>
    </section>
  );
}
