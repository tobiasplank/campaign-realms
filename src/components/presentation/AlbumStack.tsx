/**
 * An album in the DM's collection: up to three of its pictures on top of each
 * other, each a whole sheet with its own worn edge (plan
 * 20261229_plan_picture_albums.md). Without pictures an empty sheet.
 */
import Icon from '../base/Icon';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Album } from '../../lib/presentation/albums';
import type { OpenPicture } from '../../lib/presentation/store';
import { counted } from './counted';
import ParchmentPicture from './ParchmentPicture';
import '../../styles/table.css';

interface Props {
  album: Album;
  pictures: readonly OpenPicture[];
  onOpen: () => void;
  lang: Locale;
  t: TranslationDictionary['presentation'];
}

export default function AlbumStack({ album, pictures, onOpen, lang, t }: Props) {
  const sheets = pictures.slice(0, 3);
  return (
    <li className="min-w-0">
      <button type="button" className="realm-album" onClick={onOpen}>
        <span className="realm-album__stack" data-sheets={sheets.length} aria-hidden="true">
          {sheets.length === 0 && (
            <span className="realm-album__empty">
              <Icon name="folder" size="2rem" />
            </span>
          )}
          {/* The first lies on top, so it is drawn last */}
          {sheets.map((picture, index) => (
            <span key={picture.id} className="realm-album__sheet" data-behind={index}>
              <ParchmentPicture image={picture.payload.preview} fit="fill" rim={5} />
            </span>
          )).reverse()}
        </span>
        <span className="realm-album__words">
          <Icon name="folder" className="text-gold" />
          <span className="realm-album__name">{album.name}</span>
          <span className="realm-album__count">{counted(t.gallery.count, pictures.length, lang)}</span>
        </span>
      </button>
    </li>
  );
}
