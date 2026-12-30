/**
 * Cards of the action panel (S2; split from EncounterAttacks.tsx): a large
 * card per action like the sheet's tiles, with short marks for what a player
 * decides by (level, Concentration, free casts, what it uses of the turn).
 */
import type { ReactNode } from 'react';
import type { ActAction } from '../../lib/play/standardActions';
import Button from '../base/Button';
import SrdAvatar from '../base/SrdAvatar';
import Icon, { type IconName } from '../base/Icon';
import InfoDot from '../character/sheet/InfoDot';
import { ACT_ICONS } from './logSymbols';
import type { SrdImage } from '../../lib/srd/overrides';
import '../../styles/fight.css';
import '../../styles/play.css';

export interface CardMark {
  text: string;
  gold?: true;
}

interface ActionCardProps {
  icon: IconName;
  /** Picture of an SRD entry, shown instead of the symbol */
  picture?: SrdImage | null;
  /** What the picture shows; a spell unless named */
  pictureKind?: 'spell' | 'item';
  label: string;
  /** When it fits, above its values */
  when?: string | null;
  /** Its values, or why it can't be taken */
  detail: string | null;
  pressed: boolean;
  disabled: boolean;
  /** Why it can't be taken right now: the card stays readable, in grey */
  reason?: string;
  /** Short marks below the values; `gold`: good news, such as a free cast */
  marks?: readonly CardMark[];
  onClick: () => void;
  /** An "i" beside the card that opens its details without choosing it, also while it can't be taken */
  info?: { label: string; onOpen: () => void };
}

/** Symbol, name and values of an action */
export function ActionCard({ icon, picture, pictureKind = 'spell', label, when, detail, pressed, disabled, reason, marks = [], onClick, info }: ActionCardProps) {
  const card = (
    <button type="button" className={`realm-action-card ${reason ? 'realm-action-card--off' : ''}`} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {picture ? (
        <SrdAvatar kind={pictureKind} image={picture} size="md" shape="square" fallback={icon} className="realm-action-card__icon" />
      ) : (
        <span className="realm-action-card__icon">
          <Icon name={icon} />
        </span>
      )}
      <span className="flex min-w-0 flex-col">
        <span className="break-words font-serif text-base font-semibold text-heading">{label}</span>
        {reason && <span className="text-xs font-semibold text-fg-secondary">{reason}</span>}
        {when && <span className="text-xs text-fg">{when}</span>}
        {detail && <span className="text-xs text-fg-secondary">{detail}</span>}
        {marks.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-1">
            {marks.map(({ text, gold }) => (
              <span key={text} className="realm-card-mark" data-gold={gold}>
                {text}
              </span>
            ))}
          </span>
        )}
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

interface ActsCardProps {
  icon: IconName;
  label: string;
  detail: string;
  marks?: readonly CardMark[];
  acts: readonly { action: ActAction; name: string; summary: string }[];
  disabled: boolean;
  onTake: (action: ActAction) => void;
}

/** Several standard actions behind one name (Cunning Action), each with its own button */
export function ActsCard({ icon, label, detail, marks = [], acts, disabled, onTake }: ActsCardProps) {
  return (
    <div className="realm-action-card realm-action-card--acts">
      <span className="realm-action-card__icon">
        <Icon name={icon} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words font-serif text-base font-semibold text-heading">{label}</p>
        <p className="text-xs text-fg-secondary">{[detail, ...marks.map((mark) => mark.text)].join(' · ')}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {acts.map(({ action, name, summary }) => (
            <Button key={action} size="sm" variant="secondary" icon={ACT_ICONS[action]} title={summary} disabled={disabled} onClick={() => onTake(action)}>
              {name}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Cards that wait behind one line until somebody asks for them */
export function Fold({ icon, label, detail, children }: { icon: IconName; label: string; detail?: string; children: ReactNode }) {
  return (
    <details className="realm-field-fold">
      <summary>
        <Icon name={icon} className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-heading">{label}</span>
          {detail && <span className="block text-xs text-fg-secondary">{detail}</span>}
        </span>
        <Icon name="chevron-down" className="realm-field-fold__mark shrink-0 text-fg-muted" />
      </summary>
      <div className="realm-field-fold__body">{children}</div>
    </details>
  );
}
