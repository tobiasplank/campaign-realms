/** The pictures beside the table (plans 07b and 20261229_plan_picture_albums.md, DM roles; redesign, stage 8): the queue or an album, in its order, each with "Show" */
import { useEffect, useRef } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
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
  nextId: string | null;
  actions: TableActions;
  menu: (picture: OpenPicture, index: number) => ActionMenuItem[];
  t: TranslationDictionary['presentation'];
}

export default function PictureList({ pictures, shownId, nextId, actions, menu, t }: Props) {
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
    <ol ref={list} className="realm-surface realm-list-rule realm-picture-rows realm-table-list">
      {pictures.map((picture, index) => {
        const name = titleOf(picture.payload) ?? t.unnamed;
        const shown = picture.id === shownId;
        const line = [shown ? t.isShown : picture.id === nextId && t.upNext, picture.payload.once && t.gallery.once].filter(Boolean).join(' · ');
        return (
          <li key={picture.id} data-shown={shown || undefined}>
            <span className="realm-table-thumb">
              <ParchmentPicture image={picture.payload.preview} fit="fill" rim={3} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 wrap-anywhere font-serif text-base font-semibold leading-tight">{name}</span>
              {line && (
                <span className="block text-2xs text-fg-secondary" aria-current={shown || undefined}>
                  <span className={shown ? 'realm-chosen inline-block pb-2 text-fg' : undefined}>{line}</span>
                </span>
              )}
            </span>
            <span className="-mr-2 flex shrink-0 items-center">
              {!shown && (
                <Button variant="ghost" size="sm" aria-label={formatMessage(t.showNamed, { line: name })} disabled={actions.busy !== null} onClick={() => void actions.show(picture)}>
                  {t.show}
                </Button>
              )}
              <ActionMenu
                label={formatMessage(t.actionsFor, { line: name })}
                busy={actions.busy === picture.id}
                items={menu(picture, index)}
              />
            </span>
          </li>
        );
      })}
    </ol>
  );
}
