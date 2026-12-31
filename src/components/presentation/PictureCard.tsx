/** One picture of the DM's collection: its sheet, which opens it, its name, and a box to choose it together with others (plans 07b and 20261229_plan_picture_albums.md; redesign, stage 8) */
import Checkbox from '../base/Checkbox';
import type { TranslationDictionary } from '../../i18n/en';
import { titleOf } from '../../lib/presentation/albums';
import type { OpenPicture } from '../../lib/presentation/store';
import { formatMessage } from '../../lib/ui/format';
import ParchmentPicture from './ParchmentPicture';
import '../../styles/table.css';

interface Props {
  picture: OpenPicture;
  shown: boolean;
  queued: boolean;
  chosen: boolean;
  onChoose: () => void;
  onOpen: () => void;
  t: TranslationDictionary['presentation'];
}

export default function PictureCard({ picture, shown, queued, chosen, onChoose, onOpen, t }: Props) {
  const { preview, once } = picture.payload;
  const title = titleOf(picture.payload);
  const name = title ?? t.unnamed;
  const states = [shown && t.tableTitle, queued && t.queued].filter(Boolean).join(' · ');
  return (
    <li className="realm-table-card">
      <button type="button" className="realm-table-gallery__open" aria-label={[formatMessage(t.gallery.openNamed, { name }), once && t.gallery.once, states].filter(Boolean).join(', ')} onClick={onOpen}>
        <span className="realm-table-gallery__picture">
          <ParchmentPicture image={preview} fit="fill" rim={6} />
          {once && <span className="realm-table-card__once">{t.gallery.once}</span>}
        </span>
        <span className={`mt-1 line-clamp-2 wrap-anywhere text-xs ${title ? 'text-fg' : 'text-fg-secondary'}`}>{name}</span>
        {states && <span className="block text-2xs text-fg-secondary">{states}</span>}
      </button>
      <Checkbox className="realm-table-card__choose" checked={chosen} onChange={onChoose} label={formatMessage(t.gallery.chooseNamed, { name })} hideLabel />
    </li>
  );
}
