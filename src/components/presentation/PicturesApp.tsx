/** "Pictures" (plan 07b, step 1): every picture of a scene the campaign has, for DM roles; players see one once it is shown */
import { useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/identity';
import '../../i18n/parts/presentation';
import type { Identity } from '../../lib/crypto/identity';
import type { Opened, OpenPicture } from '../../lib/presentation/store';
import { SHOW_PICTURE_EVENT } from '../../lib/ui/campaignEvents';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import ParchmentPicture from './ParchmentPicture';
import { useActions } from './useActions';
import { useTable, type LoadedTable } from './useTable';
import '../../styles/table.css';

const PictureForm = later(() => import('./PictureForm'));

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
}

export default function PicturesApp(props: Props) {
  return (
    <IdentityGate userId={props.userId} labels={getTranslations(props.lang).identity}>
      {(identity) => <Pictures {...props} identity={identity} />}
    </IdentityGate>
  );
}

function Pictures({ campaignId, identity, lang }: Props & { identity: Identity }) {
  const t = getTranslations(lang).presentation;
  const { context, table, failed, reload } = useTable(campaignId, identity, true);
  const waiting = useDelayedFlag(!table && !failed);
  if (table && context) return <Gallery context={context} table={table} reload={reload} lang={lang} />;
  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  return (
    <p className="flex min-h-6 items-center gap-2 text-sm text-fg-muted" role="status">
      {waiting && (
        <>
          <Icon name="loader" className="animate-spin text-accent" />
          {t.loading}
        </>
      )}
    </p>
  );
}

function Gallery({ context, table, reload, lang }: { context: Opened; table: LoadedTable; reload: () => Promise<void>; lang: Locale }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation;
  const { pictures, queue } = table;
  const actions = useActions(context, pictures, t, reload);
  const { ask, bar } = useConfirmation(dictionary.ui.cancel);
  const [edited, setEdited] = useState<OpenPicture | null>(null);
  const shownId = table.stage?.shown?.id;

  if (pictures.length === 0) {
    return (
      <KeyEmpty
        size="stage"
        art="empty-world"
        needs="dm"
        rows={['scene_picture']}
        title={t.empty.picturesTitle}
        action={
          <Button variant="primary" icon="image" onClick={() => window.dispatchEvent(new CustomEvent(SHOW_PICTURE_EVENT))}>
            {t.dialog.title}
          </Button>
        }
      >
        {t.empty.picturesText}
      </KeyEmpty>
    );
  }
  return (
    <>
      <ul className="realm-table-gallery">
        {pictures.map((picture) => {
          const { line, note, preview } = picture.payload;
          const name = line ?? t.unnamed;
          const inQueue = queue.items.includes(picture.id);
          return (
            <li key={picture.id} className="min-w-0 space-y-2">
              <div className="realm-table-gallery__picture">
                <ParchmentPicture image={preview} fit="fill" rim={6} />
              </div>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className={`truncate text-sm ${line ? 'text-fg' : 'text-fg-muted'}`}>{name}</p>
                  {(picture.id === shownId || inQueue) && <p className="text-2xs text-fg-muted">{picture.id === shownId ? t.tableTitle : t.queued}</p>}
                  {note && <p className="line-clamp-2 text-2xs text-fg-muted">{note}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="secondary" size="sm" icon="eye" aria-label={formatMessage(t.showNamed, { line: name })} disabled={actions.busy !== null || picture.id === shownId} onClick={() => void actions.show(picture)}>
                    {t.show}
                  </Button>
                  <ActionMenu
                    label={formatMessage(t.actionsFor, { line: name })}
                    busy={actions.busy === picture.id}
                    items={[
                      inQueue
                        ? { id: 'unqueue', label: t.unqueue, icon: 'close', onSelect: () => void actions.unqueue(picture) }
                        : { id: 'enqueue', label: t.enqueue, icon: 'plus', onSelect: () => void actions.enqueue(picture) },
                      { id: 'edit', label: t.edit, icon: 'pencil', onSelect: () => setEdited(picture) },
                      { id: 'remove', label: t.remove, icon: 'trash', tone: 'danger', separated: true, onSelect: () => ask({ key: picture.id, text: t.removeAsk, label: t.remove, run: async () => void (await actions.remove(picture)) }) },
                    ]}
                  />
                </div>
              </div>
              {bar(picture.id)}
            </li>
          );
        })}
      </ul>
      {edited && <PictureForm lang={lang} context={context} previous={edited} onClose={() => setEdited(null)} onSaved={reload} />}
    </>
  );
}
