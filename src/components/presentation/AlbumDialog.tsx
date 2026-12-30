/** Naming an album, and choosing the album pictures move to, also a new one (plan 20261229_plan_picture_albums.md) */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/presentation';
import { ALBUM_LIMITS, type Album } from '../../lib/presentation/albums';
import { formatMessage } from '../../lib/ui/format';

/** A row to press, an album or no album */
const CHOICE = 'flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm break-words text-fg hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-line-strong focus-visible:outline-none';

interface Props {
  lang: Locale;
  onClose: () => void;
  /** The name of a new album (without `album`) or a new name for this one */
  onName: (name: string) => void;
  album?: Album;
  /** Pictures are moving: every album there is to choose from, and the one they stand in */
  moving?: { albums: readonly Album[]; from: string | null; onMove: (albumId: string | null) => void };
  full: boolean;
}

export default function AlbumDialog({ lang, onClose, onName, album, moving, full }: Props) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation.gallery;
  const [name, setName] = useState(album?.name ?? '');
  return (
    <Dialog open title={moving ? t.moveTitle : album ? t.rename : t.newAlbum} icon="folder" closeLabel={dictionary.ui.close} onClose={onClose}>
      <div className="space-y-4">
        {moving && (
          <ul className="space-y-1">
            {moving.albums
              .filter((entry) => entry.id !== moving.from)
              .map((entry) => (
                <li key={entry.id}>
                  <button type="button" className={CHOICE} onClick={() => moving.onMove(entry.id)}>
                    <Icon name="folder" className="shrink-0 text-gold" />
                    {entry.name}
                  </button>
                </li>
              ))}
            {moving.from !== null && (
              <li>
                <button type="button" className={CHOICE} onClick={() => moving.onMove(null)}>
                  <Icon name="image" className="shrink-0 text-fg-muted" />
                  {t.loose}
                </button>
              </li>
            )}
          </ul>
        )}
        {full && !album ? (
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <Icon name="info" />
            {formatMessage(t.albumsFull, { count: ALBUM_LIMITS.albums })}
          </p>
        ) : (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim()) onName(name.trim());
            }}
          >
            <TextField label={moving ? t.newAlbum : t.albumName} value={name} onChange={setName} maxLength={ALBUM_LIMITS.name} className="min-w-0 flex-1" />
            <Button variant={moving ? 'secondary' : 'primary'} type="submit" disabled={!name.trim()}>
              {album ? t.save : t.create}
            </Button>
          </form>
        )}
      </div>
    </Dialog>
  );
}
