/**
 * Rows of the action panel (S2; split from EncounterAttacks.tsx; redesign,
 * stage 7): picture or symbol, name, values and a line of what a player
 * decides by (distance, level, Concentration, free casts, what it uses of the
 * turn). They stand directly in a list with the classes `ACTION_LIST` (actionPanel.ts).
 */
import { Fragment, type ReactNode } from 'react';
import type { ActAction } from '../../lib/play/standardActions';
import Button from '../base/Button';
import SrdAvatar from '../base/SrdAvatar';
import Icon, { type IconName } from '../base/Icon';
import { ACT_ICONS } from './logSymbols';
import type { SrdImage } from '../../lib/srd/overrides';
import { chooseByArrow } from '../../lib/ui/choice-group';
import '../../styles/fight.css';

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
  /** One of a `radiogroup`: a circle at the end shows the choice */
  radio?: boolean;
  disabled: boolean;
  /** Why it can't be taken right now: the row stays readable, in grey */
  reason?: string;
  /** Short notes below the values; `gold`: good news, such as a free cast */
  marks?: readonly CardMark[];
  onClick: () => void;
  /** An "i" beside the row that opens its details without choosing it, also while it can't be taken */
  info?: { label: string; onOpen: () => void };
}

const Marks = ({ marks }: { marks: readonly CardMark[] }) =>
  marks.length > 0 && (
    <span className="realm-picture-rows__detail">
      {marks.map(({ text, gold }, index) => (
        <Fragment key={text}>
          {index > 0 && ', '}
          {gold ? <b className="text-gold">{text}</b> : text}
        </Fragment>
      ))}
    </span>
  );

const Symbol = ({ icon }: { icon: IconName }) => (
  <span className="realm-fight-symbol">
    <Icon name={icon} />
  </span>
);

/** Symbol, name and values of an action */
export function ActionCard({ icon, picture, pictureKind = 'spell', label, when, detail, pressed, radio = false, disabled, reason, marks = [], onClick, info }: ActionCardProps) {
  return (
    <div className="realm-fight-row" data-off={disabled || undefined}>
      <button
        type="button"
        className={`realm-picture-rows__link ${radio ? 'realm-fight-target' : ''}`}
        {...(radio ? { role: 'radio', 'aria-checked': pressed, onKeyDown: chooseByArrow } : { 'aria-pressed': pressed })}
        disabled={disabled}
        onClick={onClick}
      >
        {picture ? <SrdAvatar kind={pictureKind} image={picture} size="md" shape="square" fallback={icon} className="realm-picture-rows__picture" /> : <Symbol icon={icon} />}
        <span className="min-w-0 flex-1">
          <span className="realm-picture-rows__name">{label}</span>
          {reason && <span className="realm-fight-row__values font-bold">{reason}</span>}
          {detail && <span className="realm-fight-row__values">{detail}</span>}
          {when && <span className="realm-picture-rows__detail">{when}</span>}
          <Marks marks={marks} />
        </span>
        {radio ? <span className="realm-fight-mark" aria-hidden="true" /> : pressed && <Icon name="check-circle" className="shrink-0 text-xl text-gold" />}
      </button>
      {info && <Button variant="ghost" className="realm-btn--icon" icon="info" aria-label={info.label} title={info.label} aria-haspopup="dialog" onClick={info.onOpen} />}
    </div>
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
    <div className="realm-fight-row">
      <div className="realm-picture-rows__link">
        <Symbol icon={icon} />
        <div className="min-w-0 flex-1">
          <p className="realm-picture-rows__name">{label}</p>
          <p className="realm-picture-rows__detail">{[detail, ...marks.map((mark) => mark.text)].join(', ')}</p>
          <div className="flex flex-wrap gap-x-5">
            {acts.map(({ action, name, summary }) => (
              <Button key={action} size="sm" icon={ACT_ICONS[action]} title={summary} disabled={disabled} onClick={() => onTake(action)}>
                {name}
              </Button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Rows that wait behind one line until somebody asks for them */
export function Fold({ icon, label, detail, children }: { icon: IconName; label: string; detail?: string; children: ReactNode }) {
  return (
    <details className="realm-field-fold">
      <summary>
        <Icon name={icon} className="shrink-0 text-xl text-fg-secondary" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-fg">{label}</span>
          {detail && <span className="block text-2xs text-fg-secondary">{detail}</span>}
        </span>
        <Icon name="chevron-down" className="realm-field-fold__mark shrink-0 text-fg-secondary" />
      </summary>
      <div className="realm-field-fold__body">{children}</div>
    </details>
  );
}
