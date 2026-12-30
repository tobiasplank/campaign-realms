/** The queue beside the table (plan 07b, DM roles; redesign, stage 8): what is to be shown, in its order, each with "Show" */
import ActionMenu from '../base/ActionMenu';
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
  t: TranslationDictionary['presentation'];
}

export default function QueueList({ pictures, shownId, nextId, actions, t }: Props) {
  if (pictures.length === 0) return <p className="text-sm text-fg-secondary">{t.queueEmpty}</p>;
  return (
    <ol className="realm-surface realm-list-rule realm-picture-rows">
      {pictures.map((picture, index) => {
        const name = titleOf(picture.payload) ?? t.unnamed;
        const shown = picture.id === shownId;
        const line = [shown ? t.isShown : picture.id === nextId && t.upNext, picture.payload.once && t.gallery.once].filter(Boolean).join(' · ');
        return (
          <li key={picture.id} aria-current={shown || undefined}>
            <span className="realm-table-thumb">
              <ParchmentPicture image={picture.payload.preview} fit="fill" rim={3} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 wrap-anywhere font-serif text-base font-semibold leading-tight">{name}</span>
              {line && <span className="block text-2xs text-fg-secondary">{line}</span>}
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
                items={[
                  { id: 'up', label: t.up, icon: 'arrow-up', disabled: index === 0, onSelect: () => void actions.move(picture, -1) },
                  { id: 'down', label: t.down, icon: 'arrow-down', disabled: index === pictures.length - 1, onSelect: () => void actions.move(picture, 1) },
                  { id: 'unqueue', label: t.unqueue, icon: 'close', onSelect: () => void actions.unqueue(picture) },
                ]}
              />
            </span>
          </li>
        );
      })}
    </ol>
  );
}
