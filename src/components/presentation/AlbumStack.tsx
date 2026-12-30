/**
 * An album in the DM's collection: up to three of its pictures on top of each
 * other, each a whole sheet with its own worn edge (plan
 * 20261229_plan_picture_albums.md). Without pictures an empty sheet.
 * `AlbumList` names them beside the open one, `AlbumStack` is the card of
 * phones and of the search.
 */
import Icon from '../base/Icon';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { OpenPicture } from '../../lib/presentation/store';
import { counted } from '../../lib/ui/counted';
import ParchmentPicture from './ParchmentPicture';
import '../../styles/table.css';

/** An album, or the pictures without one */
export interface Shelf {
  id: string;
  name: string;
  pictures: readonly OpenPicture[];
}

function Sheets({ pictures, rim }: { pictures: readonly OpenPicture[]; rim: number }) {
  const sheets = pictures.slice(0, 3);
  return (
    <span className="realm-album__stack" data-sheets={sheets.length} aria-hidden="true">
      {sheets.length === 0 && (
        <span className="realm-album__empty">
          <Icon name="folder" />
        </span>
      )}
      {/* The first lies on top, so it is drawn last */}
      {sheets.map((picture, index) => (
        <span key={picture.id} className="realm-album__sheet" data-behind={index}>
          <ParchmentPicture image={picture.payload.preview} fit="fill" rim={rim} />
        </span>
      )).reverse()}
    </span>
  );
}

interface Props {
  shelf: Shelf;
  onOpen: () => void;
  lang: Locale;
  t: TranslationDictionary['presentation'];
}

export default function AlbumStack({ shelf, onOpen, lang, t }: Props) {
  return (
    <li className="min-w-0">
      <button type="button" className="realm-album" onClick={onOpen}>
        <Sheets pictures={shelf.pictures} rim={5} />
        <span className="min-w-0">
          <span className="block wrap-anywhere font-serif text-base font-semibold leading-tight">{shelf.name}</span>
          <span className="block text-2xs text-fg-secondary">{counted(t.gallery.count, shelf.pictures.length, lang)}</span>
        </span>
      </button>
    </li>
  );
}

interface ListProps {
  shelves: readonly Shelf[];
  openId: string | null;
  onOpen: (id: string) => void;
  lang: Locale;
  t: TranslationDictionary['presentation'];
}

export function AlbumList({ shelves, openId, onOpen, lang, t }: ListProps) {
  return (
    <nav aria-label={t.gallery.albums} className="min-w-0">
      <ul className="realm-surface realm-list-rule">
        {shelves.map(({ id, name, pictures }) => (
          <li key={id}>
            <button type="button" className="realm-album-row" aria-current={id === openId || undefined} onClick={() => onOpen(id)}>
              <Sheets pictures={pictures} rim={3} />
              <span className="min-w-0 flex-1">
                <span className={id === openId ? 'realm-chosen inline-block pb-2 wrap-anywhere font-semibold' : 'wrap-anywhere'}>{name}</span>
              </span>
              <span className="text-xs text-fg-secondary">
                <span aria-hidden="true">{pictures.length}</span>
                <span className="sr-only">{counted(t.gallery.count, pictures.length, lang)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
