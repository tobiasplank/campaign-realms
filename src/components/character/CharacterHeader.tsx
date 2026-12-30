/**
 * The head of a character sheet, shared by the owner's character page, the
 * campaign view of other members' characters (CharacterReview) and NPC pages:
 * portrait, name, species / class / level, the actions, then what is used all
 * the time (hit points, rests, conditions, experience, core values). It is
 * the left column of `SheetLayout`; on phones the portrait lies behind the
 * name. A consumable dragged from the inventory onto the portrait is used up.
 */
import type { ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import { formatMessage } from '../../lib/ui/format';
import { usePortraitDrop } from '../play/itemDrag';
import { BriefValues, type SheetBrief } from './SheetLayout';
import '../../styles/sheet.css';

/** What a sheet puts into its head */
export interface HeadParts {
  /** Hit points, Armor Class, damage, healing and rests */
  vitals?: ReactNode;
  /** Conditions and Heroic Inspiration */
  status?: ReactNode;
  /** Proficiency Bonus, Initiative, Speed, Passive Perception */
  values?: ReactNode;
  brief?: SheetBrief;
}

export function CharacterHeader({
  portrait,
  name,
  nameAction,
  naming,
  subtitle,
  children,
  actions,
  experience,
  parts = {},
  dictionary,
}: {
  portrait: ReactNode;
  name: string;
  /** Behind the name (NPCs: change name and role) */
  nameAction?: ReactNode;
  /** The fields for name and role in place of both, while they are changed */
  naming?: ReactNode;
  subtitle?: string | null;
  /** Lines below the name (draft tag, approval, played by) */
  children?: ReactNode;
  actions?: ReactNode;
  /** The XP bar or the level grant */
  experience?: ReactNode;
  parts?: HeadParts;
  dictionary: TranslationDictionary;
}) {
  const drop = usePortraitDrop();
  return (
    <header className="realm-sheet-head">
      <div className="realm-sheet-head__picture" {...drop}>
        {/* Phones: the whole portrait stands below the bar, its colors fill what is left around it */}
        <div className="realm-sheet-head__backdrop" aria-hidden="true">
          {portrait}
        </div>
        {portrait}
      </div>
      <div className="realm-sheet-head__identity">
        {naming ?? (
          <>
            <h1 className="realm-on-picture font-serif text-3xl font-medium leading-tight text-heading break-words">
              {name}
              {nameAction}
            </h1>
            {subtitle && <p className="realm-on-picture realm-sheet-head__whole text-sm text-fg-secondary">{subtitle}</p>}
            {parts.brief && (
              <p className="realm-on-picture realm-sheet-head__brief">
                <BriefValues brief={parts.brief} dictionary={dictionary} />
              </p>
            )}
          </>
        )}
        <div className="realm-sheet-head__whole space-y-1">{children}</div>
        {actions && <div className="realm-sheet-head__actions">{actions}</div>}
      </div>
      <div className="realm-sheet-head__whole realm-sheet-head__play">
        {parts.vitals}
        {parts.status && <div className="realm-surface realm-list-rule px-4">{parts.status}</div>}
        {experience}
        {parts.values}
      </div>
    </header>
  );
}

/**
 * Edit and checkpoints as buttons, duplicate and delete in the menu with the
 * three dots; Whoever may not
 * use them reads why (`lockedReason`, another member's character).
 */
export function OwnerActions({
  dictionary,
  complete,
  name = '',
  editHref,
  checkpointsHref,
  onDuplicate,
  onDelete,
  busy = null,
  damaged = false,
  lockedReason,
}: {
  dictionary: TranslationDictionary;
  complete: boolean;
  /** Names the menu */
  name?: string;
  editHref?: string;
  checkpointsHref?: string;
  onDuplicate?: () => void;
  onDelete?: () => Promise<void> | void;
  busy?: 'duplicate' | 'delete' | null;
  damaged?: boolean;
  /** Why these actions are not available */
  lockedReason?: string;
}) {
  const t = dictionary.characters.card;
  const confirmation = useConfirmation(dictionary.ui.cancel);
  if (lockedReason) return <p className="realm-sheet-head__whole text-xs text-fg-secondary">{lockedReason}</p>;
  const menu: ActionMenuItem[] = [
    ...(onDuplicate ? [{ id: 'duplicate', label: t.duplicate, icon: 'files' as const, disabled: damaged, onSelect: onDuplicate }] : []),
    ...(onDelete
      ? [{ id: 'delete', label: t.delete, icon: 'trash' as const, tone: 'danger' as const, separated: onDuplicate !== undefined, onSelect: () => confirmation.ask({ key: 'delete', text: t.deleteConfirm, label: t.delete, run: async () => onDelete() }) }]
      : []),
  ];
  return (
    <>
      {editHref && (
        <a className={`realm-btn realm-btn--${complete ? 'secondary' : 'primary'} realm-btn--sm realm-sheet-head__whole`} href={editHref}>
          {complete && <Icon name="pencil" />}
          {complete ? t.edit : t.continueEditing}
        </a>
      )}
      {checkpointsHref && (
        <a className="realm-btn realm-btn--secondary realm-btn--sm realm-sheet-head__whole" href={checkpointsHref}>
          <Icon name="history" />
          {t.checkpoints}
        </a>
      )}
      {menu.length > 0 && (
        <div className="realm-sheet-head__menu">
          <ActionMenu label={formatMessage(t.menu, { name })} items={menu} busy={busy !== null} />
        </div>
      )}
      {confirmation.bar('delete')}
    </>
  );
}

/** The way to the next level, beside the experience that brought it; `onLevelUp` celebrates it first, a click for a new tab goes straight there */
export function LevelUpLink({ href, onLevelUp, dictionary }: { href: string; onLevelUp: () => void; dictionary: TranslationDictionary }) {
  return (
    <a
      className="realm-btn realm-btn--secondary realm-btn--sm -ml-2.5"
      href={href}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        onLevelUp();
      }}
    >
      <Icon name="level-up" />
      {dictionary.characters.card.levelUp}
    </a>
  );
}
