/**
 * The head of a character sheet, shared by the owner's character page and
 * the campaign view of other members' characters (CharacterReview): portrait,
 * name, species / class / level, extra lines (XP bar, draft, played by), the
 * vital values (shield, potion, capsules) and a foot row with the conditions
 * and the actions. It sits in the hero frame of the chosen frame set. Owner actions keep their place for everyone:
 * whoever may not use them sees them greyed out (`OwnerActions` with
 * `lockedReason`); DM roles get their own actions instead (approve, remove).
 */
import type { ReactNode } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../styles/sheet.css';

export function CharacterHeader({
  portrait,
  name,
  nameAction,
  naming,
  subtitle,
  children,
  actions,
  aside,
  vitals,
  conditions,
}: {
  portrait: ReactNode;
  name: string;
  /** Behind the name (NPCs: change name and role) */
  nameAction?: ReactNode;
  /** The fields for name and role in place of both, while they are changed */
  naming?: ReactNode;
  subtitle?: string | null;
  /** Lines below the name (draft tag, XP bar, played by) */
  children?: ReactNode;
  /** Buttons at the bottom right */
  actions?: ReactNode;
  /** Next to the buttons (approval state) */
  aside?: ReactNode;
  /** Shield, potion and capsules on the right of the name (phase F2) */
  vitals?: ReactNode;
  /** Conditions row at the bottom left */
  conditions?: ReactNode;
}) {
  return (
    <header className="realm-frame realm-frame--hero realm-sheet-head">
      <div className="realm-sheet-head__main">
        <div className="flex flex-col items-center sm:flex-row gap-5 flex-1">
          {portrait}
          <div className="min-w-[8rem] max-w-full flex-1 space-y-1 text-center sm:text-left">
            {naming ?? (
              <>
                <h1 className="font-serif text-3xl font-bold text-heading break-words">
                  {name}
                  {nameAction}
                </h1>
                {subtitle && <p className="text-fg-secondary">{subtitle}</p>}
              </>
            )}
            {children}
          </div>
        </div>
        {vitals && <div className="realm-sheet-head__vitals">{vitals}</div>}
      </div>
      {(conditions || actions || aside) && (
        <div className="realm-sheet-head__foot">
          <div className="min-w-0">{conditions}</div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {aside}
            {actions}
          </div>
        </div>
      )}
    </header>
  );
}

/**
 * Edit, checkpoints, duplicate and delete in one look (secondary, small); only
 * Delete turns red on hover and focus. With `lockedReason` every button is
 * greyed out with the reason as its tooltip (another member's character).
 */
export function OwnerActions({
  dictionary,
  complete,
  editHref,
  checkpointsHref,
  levelUpHref,
  onLevelUp,
  onDuplicate,
  onDelete,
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
  /** Celebrates the level before the wizard; a click for a new tab goes straight there */
  onLevelUp?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => Promise<void> | void;
  busy?: 'duplicate' | 'delete' | null;
  damaged?: boolean;
  /** Why these actions are not available (greyed out) */
  lockedReason?: string;
}) {
  const t = dictionary.characters.card;
  if (lockedReason) {
    const locked = (icon: 'pencil' | 'history' | 'files' | 'trash', label: string) => (
      <Button variant="secondary" size="sm" icon={icon} className="justify-center" disabled title={lockedReason} aria-label={`${label}: ${lockedReason}`}>
        {label}
      </Button>
    );
    return (
      <>
        {locked('pencil', t.edit)}
        {locked('history', t.checkpoints)}
        {locked('files', t.duplicate)}
        {locked('trash', t.delete)}
      </>
    );
  }
  return (
    <>
      {levelUpHref && (
        <a
          className="realm-btn realm-btn--primary realm-btn--sm col-span-2 justify-center"
          href={levelUpHref}
          onClick={(event) => {
            if (!onLevelUp || event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            onLevelUp();
          }}
        >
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
        <a className="realm-btn realm-btn--secondary realm-btn--sm justify-center" href={checkpointsHref}>
          <Icon name="history" />
          {t.checkpoints}
        </a>
      )}
      {onDuplicate && (
        <Button variant="secondary" size="sm" icon="files" className="justify-center" busy={busy === 'duplicate'} disabled={busy !== null || damaged} onClick={onDuplicate}>
          {busy === 'duplicate' ? t.duplicating : t.duplicate}
        </Button>
      )}
      {onDelete && (
        <ConfirmButton
          variant="secondary"
          tone="danger-hover"
          size="sm"
          icon="trash"
          className="justify-center"
          confirmLabel={t.deleteConfirm}
          busy={busy === 'delete'}
          disabled={busy !== null}
          onConfirm={onDelete}
        >
          {t.delete}
        </ConfirmButton>
      )}
    </>
  );
}
