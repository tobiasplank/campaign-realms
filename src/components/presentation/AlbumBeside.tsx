/** An album beside the table (plan 20261229_plan_picture_albums.md, step 3): which one, how far it is, and its pictures */
import SelectField from '../base/SelectField';
import type { TranslationDictionary } from '../../i18n/en';
import type { Album } from '../../lib/presentation/albums';
import type { StageQueuePayload } from '../../lib/presentation/stage';
import type { OpenPicture } from '../../lib/presentation/store';
import { formatMessage } from '../../lib/ui/format';
import PictureList from './PictureList';
import { pictureRow } from './rows';
import type { TableActions } from './useActions';

export interface FilledAlbum {
  album: Album;
  pictures: OpenPicture[];
}

interface Props {
  albums: readonly FilledAlbum[];
  open: FilledAlbum;
  onOpen: (id: string) => void;
  queue: StageQueuePayload;
  shownId: string | null;
  nextId: string | null;
  actions: TableActions;
  t: TranslationDictionary['presentation'];
  /** "3 pictures", while none of them is shown */
  count: string;
}

export default function AlbumBeside({ albums, open, onOpen, queue, shownId, nextId, actions, t, count }: Props) {
  const at = open.pictures.findIndex(({ id }) => id === shownId);
  const waiting = actions.busy !== null;
  return (
    <>
      <div className="space-y-1.5">
        <SelectField label={t.album.label} hideLabel value={open.album.id} options={albums.map(({ album }) => ({ value: album.id, label: album.name }))} onChange={onOpen} />
        <p className="text-xs text-fg-secondary">{at < 0 ? count : formatMessage(t.album.position, { at: at + 1, total: open.pictures.length })}</p>
      </div>
      <PictureList
        rows={open.pictures.map(pictureRow)}
        onShow={({ picture }) => void actions.show(picture)}
        shownId={shownId}
        nextId={nextId}
        actions={actions}
        t={t}
        menu={({ picture }) => {
          const { once } = picture.payload;
          const shown = picture.id === shownId;
          return [
            { id: 'once', label: once ? t.showLasting : t.showOnce, icon: once ? 'history' : 'eye-off', disabled: waiting || shown, onSelect: () => void actions.show(picture, !once) },
            queue.items.includes(picture.id)
              ? { id: 'unqueue', label: t.unqueue, icon: 'close', disabled: waiting, onSelect: () => void actions.unqueue(picture) }
              : { id: 'enqueue', label: t.enqueue, icon: 'plus', disabled: waiting, onSelect: () => void actions.enqueue([picture]) },
          ];
        }}
      />
    </>
  );
}
