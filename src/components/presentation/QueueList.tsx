/** The pictures beside the table (plan 07b, DM roles; redesign, stage 8): the queue or an album, in its order, each with "Show" */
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

export default function QueueList({ pictures, shownId, nextId, actions, menu, t }: Props) {
  return (
    <ol className="realm-surface realm-list-rule realm-picture-rows">
      {pictures.map((picture, index) => {
        const name = titleOf(picture.payload) ?? t.unnamed;
        const shown = picture.id === shownId;
        const line = [shown ? t.isShown : picture.id === nextId && t.upNext, picture.payload.once && t.gallery.once].filter(Boolean).join(' · ');
        return (
          <li key={picture.id}>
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
