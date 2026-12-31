/**
 * What the steps of building a character choose with (redesign, stage 6):
 * a heading that says how much is chosen, rows with a picture and a short
 * text, tiles with a large picture, and plain words for small choices. The
 * whole row chooses; its details open beside the mark.
 */
import type { ReactNode } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { chooseByArrow } from '../../../lib/ui/choice-group';
import '../../../styles/choice.css';

/** More places than this are a number only */
const DOTS_MAX = 8;

export function ChoiceHead({ id, title, hint, picked, count, progress, children }: { id?: string; title: string; hint?: string; picked?: number; count?: number; progress?: string; children?: ReactNode }) {
  return (
    <div className="realm-choice-head">
      <h3 id={id} className="min-w-0 font-serif text-2xl leading-tight font-medium text-heading">
        {title}
        {hint && <span className="block font-sans text-xs font-normal text-fg-secondary">{hint}</span>}
      </h3>
      {progress && picked !== undefined && count !== undefined && (
        <span className="realm-choice-head__count" data-open={picked < count || undefined}>
          {progress}
          {count <= DOTS_MAX && <Dots filled={picked} count={count} />}
        </span>
      )}
      {children}
    </div>
  );
}

/** As many circles as there are places, the taken ones filled */
export function Dots({ filled, count }: { filled: number; count: number }) {
  return (
    <span className="realm-choice-dots" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <i key={index} data-filled={index < filled || undefined} />
      ))}
    </span>
  );
}

type Role = 'radio' | 'checkbox';

interface ChoiceListProps {
  label: string;
  role: Role;
  /** Short names stand in two columns on every screen, `wide` ones where there is room */
  columns?: boolean | 'wide';
  children: ReactNode;
}

export const ChoiceList = ({ label, role, columns, children }: ChoiceListProps) => (
  <div role={role === 'radio' ? 'radiogroup' : 'group'} aria-label={label} className="realm-surface realm-list-rule realm-choice-list" data-columns={columns || undefined}>
    {children}
  </div>
);

interface ChoiceRowProps {
  role: Role;
  title: string;
  text?: string;
  /** Second line of the text, quieter */
  more?: string;
  checked: boolean;
  onSelect: () => void;
  disabled?: boolean;
  /** The character has it from elsewhere: a lock instead of the circle */
  locked?: boolean;
  picture?: ReactNode;
  /** Begins with its circle also without a text or beside a picture, where the lists around it do */
  circle?: boolean;
  /** Where the option comes from when that is not the normal case */
  origin?: string;
  /** Why it can't be chosen, or what has to happen first */
  hint?: string;
  hintTone?: 'warning';
  /** Below the texts, e.g. pictures of what is in it */
  children?: ReactNode;
  info?: { label: string; open: () => void };
  /** Beside the mark, e.g. how often */
  end?: ReactNode;
}

export function ChoiceRow({ role, title, text, more, checked, onSelect, disabled = false, locked = false, picture, circle = false, origin, hint, hintTone, children, info, end }: ChoiceRowProps) {
  // Without a picture a single choice begins with its circle, as everywhere
  const leads = role === 'radio' && (circle || (!picture && Boolean(text || children)));
  const mark = locked ? (
    <Icon name="lock" className="realm-choice-row__lock" />
  ) : (
    <span className="realm-choice-mark" data-checked={checked || undefined} data-dot={leads || undefined} aria-hidden="true">
      {!leads && <Icon name="check" />}
    </span>
  );
  return (
    <div className="realm-choice-row" data-checked={checked || undefined} data-disabled={(disabled && !checked) || undefined}>
      {leads && mark}
      <button type="button" role={role} aria-checked={checked} disabled={disabled} className="realm-choice-row__main" onClick={onSelect} onKeyDown={role === 'radio' ? chooseByArrow : undefined}>
        {picture && (
          <span className="realm-choice-row__picture" aria-hidden="true">
            {picture}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={picture || text ? 'realm-choice-row__name' : 'realm-choice-row__word'}>{title}</span>
          {origin && <span className="realm-choice-row__origin">{origin}</span>}
          {text && <span className="realm-choice-row__text">{text}</span>}
          {more && <span className="realm-choice-row__text">{more}</span>}
          {children}
          {hint && (
            <span className="realm-choice-row__hint" data-tone={hintTone}>
              {hint}
            </span>
          )}
        </span>
      </button>
      {end}
      {info && <Button size="sm" icon="info" className="realm-choice-row__info" aria-label={info.label} onClick={info.open} />}
      {!leads && mark}
    </div>
  );
}

export const ChoiceTiles = ({ label, role, small, children }: { label: string; role: Role; small?: boolean; children: ReactNode }) => (
  <div role={role === 'radio' ? 'radiogroup' : 'group'} aria-label={label} className="realm-choice-tiles" data-small={small || undefined}>
    {children}
  </div>
);

interface ChoiceTileProps {
  role: Role;
  title: string;
  text?: string;
  hint?: string;
  picture: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export const ChoiceTile = ({ role, title, text, hint, picture, checked, disabled, onSelect }: ChoiceTileProps) => (
  <button type="button" role={role} aria-checked={checked} disabled={disabled} className="realm-choice-tile" onClick={onSelect} onKeyDown={role === 'radio' ? chooseByArrow : undefined}>
    <span className="realm-choice-tile__picture" aria-hidden="true">
      {picture}
    </span>
    <span className={checked ? 'realm-choice-tile__name realm-chosen' : 'realm-choice-tile__name'}>{title}</span>
    {text && <span className="realm-choice-tile__text">{text}</span>}
    {hint && <span className="realm-choice-tile__text">{hint}</span>}
  </button>
);

interface Word<T extends string> {
  value: T;
  label: string;
  checked: boolean;
  disabled?: boolean;
}

/** A few short words to choose from, the golden stroke under the chosen */
export function ChoiceWords<T extends string>({ label, role, words, onSelect }: { label: string; role: Role; words: readonly Word<T>[]; onSelect: (value: T) => void }) {
  return (
    <div role={role === 'radio' ? 'radiogroup' : 'group'} aria-label={label} className="realm-choice-words">
      {words.map(({ value, label: name, checked, disabled }) => (
        <button key={value} type="button" role={role} aria-checked={checked} disabled={disabled} className={checked ? 'realm-chosen' : undefined} onClick={() => onSelect(value)} onKeyDown={role === 'radio' ? chooseByArrow : undefined}>
          {name}
        </button>
      ))}
    </div>
  );
}

/** Name and value of a few facts, one below the other */
export const ChoiceFacts = ({ facts }: { facts: readonly (readonly [string, string] | null)[] }) => (
  <dl className="realm-choice-facts">
    {facts.map(
      (fact) =>
        fact && (
          <div key={fact[0]}>
            <dt>{fact[0]}</dt>
            <dd>{fact[1]}</dd>
          </div>
        ),
    )}
  </dl>
);
