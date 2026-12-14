/**
 * The head of a character sheet, shared by the owner's character page and
 * the campaign view of other members' characters (CharacterReview): portrait,
 * name, species / class / level, extra lines (XP bar, draft, played by) and
 * the actions on the right. Owner actions keep their place for everyone:
 * whoever may not use them sees them greyed out (`OwnerActions` with
 * `lockedReason`); DM roles get their own actions instead (approve, remove).
 */
import type { ReactNode } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';

export function CharacterHeader({
  portrait,
  name,
  subtitle,
  children,
  actions,
  aside,
}: {
  portrait: ReactNode;
  name: string;
  subtitle?: string | null;
  /** Lines below the name (draft tag, XP bar, played by) */
  children?: ReactNode;
  /** Buttons on the right */
  actions?: ReactNode;
  /** Below the buttons (approval state) */
  aside?: ReactNode;
}) {
  return (
    <header className="flex flex-col sm:flex-row sm:items-center gap-5 p-5 rounded-xl border border-line bg-surface">
      {portrait}
      <div className="min-w-0 flex-1 space-y-1">
        <h1 className="font-serif text-2xl font-bold text-heading truncate">{name}</h1>
        {subtitle && <p className="text-sm text-fg-muted">{subtitle}</p>}
        {children}
      </div>
      {(actions || aside) && (
        <div className="flex flex-col items-stretch gap-3 sm:items-end sm:self-stretch sm:justify-between">
          {actions && <div className="grid grid-cols-2 gap-2">{actions}</div>}
          {aside}
        </div>
      )}
    </header>
  );
}

/**
 * Edit, checkpoints, duplicate and delete. With `lockedReason` every button
 * is greyed out with the reason as its tooltip (another member's character).
 */
export function OwnerActions({
  dictionary,
  complete,
  editHref,
  checkpointsHref,
  levelUpHref,
  onDuplicate,
  onDelete,
  onHandOver,
  busy = null,
  damaged = false,
  lockedReason,
}: {
  dictionary: TranslationDictionary;
  complete: boolean;
  editHref?: string;
  checkpointsHref?: string;
  /** A level up is available */
  levelUpHref?: string | null;
  onDuplicate?: () => void;
  onDelete?: () => Promise<void> | void;
  /** DM roles: hand the character to a player or park it in reserve */
  onHandOver?: () => void;
  busy?: 'duplicate' | 'delete' | null;
  damaged?: boolean;
  /** Why these actions are not available (greyed out) */
  lockedReason?: string;
}) {
  const t = dictionary.characters.card;
  if (lockedReason) {
    const locked = (icon: 'pencil' | 'history' | 'files' | 'trash', label: string, variant: 'secondary' | 'ghost') => (
      <Button variant={variant} size="sm" icon={icon} className="justify-center" disabled title={lockedReason} aria-label={`${label}: ${lockedReason}`}>
        {label}
      </Button>
    );
    return (
      <>
        {locked('pencil', t.edit, 'secondary')}
        {locked('history', t.checkpoints, 'ghost')}
        {locked('files', t.duplicate, 'secondary')}
        {locked('trash', t.delete, 'ghost')}
      </>
    );
  }
  return (
    <>
      {levelUpHref && (
        <a className="realm-btn realm-btn--primary realm-btn--sm col-span-2 justify-center" href={levelUpHref}>
          <Icon name="level-up" />
          {t.levelUp}
        </a>
      )}
      {editHref && (
        <a className={`realm-btn realm-btn--${complete ? 'secondary' : 'primary'} realm-btn--sm justify-center`} href={editHref}>
          <Icon name="pencil" />
          {complete ? t.edit : t.continueEditing}
        </a>
      )}
      {checkpointsHref && (
        <a className="realm-btn realm-btn--ghost realm-btn--sm justify-center" href={checkpointsHref}>
          <Icon name="history" />
          {t.checkpoints}
        </a>
      )}
      {onDuplicate && (
        <Button variant="secondary" size="sm" icon="files" className="justify-center" busy={busy === 'duplicate'} disabled={busy !== null || damaged} onClick={onDuplicate}>
          {busy === 'duplicate' ? t.duplicating : t.duplicate}
        </Button>
      )}
      {onHandOver && (
        <Button variant="secondary" size="sm" icon="user-check" className="justify-center" disabled={busy !== null || damaged} onClick={onHandOver}>
          {dictionary.characters.handover.action}
        </Button>
      )}
      {onDelete && (
        <ConfirmButton variant="ghost" size="sm" icon="trash" className="justify-center" confirmLabel={t.deleteConfirm} busy={busy === 'delete'} disabled={busy !== null} onConfirm={onDelete}>
          {t.delete}
        </ConfirmButton>
      )}
    </>
  );
}
