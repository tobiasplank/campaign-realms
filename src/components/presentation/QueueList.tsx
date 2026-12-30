/** The queue beside the table (plan 07b, DM roles): what is to be shown, in its order; a click shows it */
import ActionMenu from '../base/ActionMenu';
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
  t: TranslationDictionary['presentation'];
}

export default function QueueList({ pictures, shownId, actions, t }: Props) {
  if (pictures.length === 0) return <p className="text-xs text-fg-muted">{t.queueEmpty}</p>;
  return (
    <ol className="space-y-1">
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
                <span className="line-clamp-2 wrap-anywhere text-sm text-fg">{name}</span>
                <span className="block text-2xs text-fg-muted">{shown ? t.kindShown : t.kind}</span>
              </span>
            </button>
            <ActionMenu
              label={formatMessage(t.actionsFor, { line: name })}
              busy={actions.busy === picture.id}
              items={[
                { id: 'up', label: t.up, icon: 'arrow-up', disabled: index === 0, onSelect: () => void actions.move(picture, -1) },
                { id: 'down', label: t.down, icon: 'arrow-down', disabled: index === pictures.length - 1, onSelect: () => void actions.move(picture, 1) },
                { id: 'unqueue', label: t.unqueue, icon: 'close', onSelect: () => void actions.unqueue(picture) },
              ]}
            />
          </li>
        );
      })}
    </ol>
  );
}
