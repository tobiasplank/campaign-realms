/** The pictures beside the table (plans 07b and 20261229_plan_picture_albums.md, DM roles): the queue or an album, in its order; a click shows one */
import { useEffect, useRef } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/presentation';
import { titleOf } from '../../lib/presentation/albums';
import type { OpenPicture } from '../../lib/presentation/store';
import { formatMessage } from '../../lib/ui/format';
import ParchmentPicture from './ParchmentPicture';
import type { TableActions } from './useActions';
import '../../styles/table.css';

interface Props {
  pictures: readonly OpenPicture[];
  shownId: string | null;
  actions: TableActions;
  menu: (picture: OpenPicture, index: number) => ActionMenuItem[];
  t: TranslationDictionary['presentation'];
}

export default function PictureList({ pictures, shownId, actions, menu, t }: Props) {
  const list = useRef<HTMLOListElement>(null);
  // Only the list scrolls to what is shown, never the page
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[data-shown]');
    if (!box || !row) return;
    const [outer, inner] = [box.getBoundingClientRect(), row.getBoundingClientRect()];
    if (inner.top < outer.top) box.scrollTop -= outer.top - inner.top;
    else if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom;
  }, [shownId]);
  return (
    <ol ref={list} className="realm-table-list space-y-1">
      {pictures.map((picture, index) => {
        const name = titleOf(picture.payload) ?? t.unnamed;
        const shown = picture.id === shownId;
        return (
          <li key={picture.id} className="realm-table-row" data-shown={shown || undefined}>
            <button type="button" className="realm-table-row__show" aria-label={formatMessage(t.showNamed, { line: name })} aria-current={shown || undefined} disabled={actions.busy !== null} onClick={() => void actions.show(picture)}>
              <span className="realm-table-thumb">
                <ParchmentPicture image={picture.payload.preview} fit="fill" rim={3} />
              </span>
              <span className="min-w-0">
                <span className="realm-table-row__name line-clamp-2 text-sm text-fg">{name}</span>
                <span className="block text-2xs text-fg-muted">{shown ? t.kindShown : t.kind}</span>
              </span>
            </button>
            <ActionMenu label={formatMessage(t.actionsFor, { line: name })} busy={actions.busy === picture.id} items={menu(picture, index)} />
          </li>
        );
      })}
    </ol>
  );
}
