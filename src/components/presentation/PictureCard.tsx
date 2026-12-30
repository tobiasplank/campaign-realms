/** One picture of the DM's collection: its sheet, its name and what can be done with it; while several are chosen, a click chooses it (plans 07b and 20261229_plan_picture_albums.md) */
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import { titleOf } from '../../lib/presentation/albums';
import type { OpenPicture } from '../../lib/presentation/store';
import { formatMessage } from '../../lib/ui/format';
import ParchmentPicture from './ParchmentPicture';
import '../../styles/table.css';

export interface CardActions {
  show: (picture: OpenPicture, once?: boolean) => void;
  enqueue: (picture: OpenPicture) => void;
  unqueue: (picture: OpenPicture) => void;
  move: (picture: OpenPicture) => void;
  takeOut: (picture: OpenPicture) => void;
  edit: (picture: OpenPicture) => void;
  remove: (picture: OpenPicture) => void;
}

interface Props {
  picture: OpenPicture;
  shown: boolean;
  queued: boolean;
  inAlbum: boolean;
  /** Something runs: nothing else starts */
  waiting: boolean;
  busy: boolean;
  /** Null while nothing is being chosen */
  chosen: boolean | null;
  onChoose: () => void;
  actions: CardActions;
  t: TranslationDictionary['presentation'];
  children?: React.ReactNode;
}

export default function PictureCard({ picture, shown, queued, inAlbum, waiting, busy, chosen, onChoose, actions, t, children }: Props) {
  const { note, preview, once } = picture.payload;
  const title = titleOf(picture.payload);
  const name = title ?? t.unnamed;
  const states = [shown && t.tableTitle, queued && t.queued, once && t.gallery.once].filter(Boolean).join(' · ');
  const items: ActionMenuItem[] = [
    { id: 'show', label: t.show, icon: 'eye', disabled: waiting || shown, onSelect: () => actions.show(picture) },
    { id: 'once', label: once ? t.showLasting : t.showOnce, icon: once ? 'history' : 'eye-off', disabled: waiting || shown, onSelect: () => actions.show(picture, !once) },
    queued
      ? { id: 'unqueue', label: t.unqueue, icon: 'close', disabled: waiting, onSelect: () => actions.unqueue(picture) }
      : { id: 'enqueue', label: t.enqueue, icon: 'plus', disabled: waiting, onSelect: () => actions.enqueue(picture) },
    { id: 'move', label: inAlbum ? t.gallery.moveOther : t.gallery.move, icon: 'folder', disabled: waiting, onSelect: () => actions.move(picture) },
    ...(inAlbum ? [{ id: 'take-out', label: t.gallery.takeOut, icon: 'arrow-left' as const, disabled: waiting, onSelect: () => actions.takeOut(picture) }] : []),
    { id: 'edit', label: t.edit, icon: 'pencil', onSelect: () => actions.edit(picture) },
    { id: 'remove', label: t.remove, icon: 'trash', tone: 'danger', separated: true, disabled: waiting, onSelect: () => actions.remove(picture) },
  ];
  return (
    <li className="min-w-0 space-y-2">
      <button
        type="button"
        className="realm-table-gallery__open"
        aria-label={chosen === null ? formatMessage(t.gallery.editNamed, { name }) : name}
        aria-pressed={chosen ?? undefined}
        onClick={() => (chosen === null ? actions.edit(picture) : onChoose())}
      >
        <span className="realm-table-gallery__picture">
          <ParchmentPicture image={preview} fit="fill" rim={6} />
        </span>
        {chosen !== null && (
          <span className="realm-table-gallery__tick" aria-hidden="true">
            {chosen && <Icon name="check" size="1rem" />}
          </span>
        )}
      </button>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`truncate text-sm ${title ? 'text-fg' : 'text-fg-muted'}`}>{name}</p>
          {states && <p className="text-2xs text-fg-muted">{states}</p>}
          {note && <p className="line-clamp-2 text-2xs text-fg-muted">{note}</p>}
        </div>
        {chosen === null && <ActionMenu label={formatMessage(t.actionsFor, { line: name })} busy={busy} items={items} />}
      </div>
      {children}
    </li>
  );
}
