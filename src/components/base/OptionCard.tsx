/**
 * OptionCard: React counterpart of OptionCard.astro (same .realm-option-card styling).
 * role "radio" for single choice (classes, species), "checkbox" for multi-select
 * (campaign modules). The parent provides the matching group role. `media`
 * puts a picture (class emblem) in a column left of the texts.
 */
import type { ReactNode } from 'react';
import Icon, { type IconName } from './Icon';

interface OptionCardProps {
  title: string;
  checked: boolean;
  onSelect: () => void;
  role?: 'radio' | 'checkbox';
  description?: string;
  icon?: IconName;
  badge?: string;
  /** Where the option comes from when that is not the normal case (content of the campaign) */
  origin?: string;
  /** Text shown while the option is active (replaces the check mark) */
  activeLabel?: string;
  disabled?: boolean;
  className?: string;
  /** Short line at the bottom, e.g. why the option is unavailable */
  hint?: string;
  /** 'warning' marks a conflict the player has to resolve */
  hintTone?: 'muted' | 'warning';
  /** Extra content below the description */
  children?: ReactNode;
  /** A picture left of the texts, e.g. the class emblem */
  media?: ReactNode;
}

export default function OptionCard({
  title,
  checked,
  onSelect,
  role = 'radio',
  description,
  icon,
  badge,
  origin,
  activeLabel,
  disabled = false,
  className,
  hint,
  hintTone = 'muted',
  children,
  media,
}: OptionCardProps) {
  const body = (
    <>
      <span className={`flex items-start justify-between gap-2 w-full ${media && badge ? 'flex-wrap' : ''}`}>
        <span className="flex items-center gap-2 min-w-0">
          {icon && <Icon name={icon} className="text-accent text-lg" />}
          <span className={`min-w-0 font-serif font-bold text-sm text-fg ${media ? 'break-words' : 'truncate'}`}>{title}</span>
        </span>
        <span className={`flex items-center gap-1.5 ${media ? 'min-w-0 max-w-full' : 'shrink-0'}`}>
          {activeLabel && <span className="realm-option-card__active">{activeLabel}</span>}
          {origin && <span className="realm-option-card__origin">{origin}</span>}
          {badge && <span className="realm-option-card__badge">{badge}</span>}
          <Icon name="check" className="realm-option-card__check" />
        </span>
      </span>
      {description && <span className="block text-xs text-fg-muted leading-relaxed">{description}</span>}
      {children}
      {hint && (
        <span className="realm-option-card__hint" data-tone={hintTone}>
          <Icon name={hintTone === 'warning' ? 'warning' : 'info'} />
          {hint}
        </span>
      )}
    </>
  );
  return (
    <button
      type="button"
      role={role}
      aria-checked={checked ? 'true' : 'false'}
      disabled={disabled}
      onClick={onSelect}
      className={className ? `realm-option-card group ${className}` : 'realm-option-card group'}
      data-media={media ? 'true' : undefined}
    >
      {media ? (
        <>
          <span className="realm-option-card__media" aria-hidden="true">
            {media}
          </span>
          <span className="realm-option-card__body">{body}</span>
        </>
      ) : (
        body
      )}
    </button>
  );
}
