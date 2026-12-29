/** "Pictures" (plans 07b and 20261229_plan_picture_albums.md): the DM's collection of pictures with its albums; players see one once it is shown */
import { useEffect, useMemo, useRef, useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import SearchField from '../base/SearchField';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/identity';
import '../../i18n/parts/presentation';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { Identity } from '../../lib/crypto/identity';
import { ALBUM_LIMITS, albumOf, movedTo, NO_ALBUMS, renamed, searched, sorted, withAlbum, withoutAlbum, type Album, type AlbumsPayload } from '../../lib/presentation/albums';
import type { Opened, OpenPicture } from '../../lib/presentation/store';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { isObject, isUuid } from '../../lib/validate';
import AddingStatus from './AddingStatus';
import AlbumStack from './AlbumStack';
import { counted } from './counted';
import PictureCard, { type CardActions } from './PictureCard';
import PictureSpace from './PictureSpace';
import { useActions } from './useActions';
import { useAdding } from './useAdding';
import { useTable, type LoadedTable } from './useTable';
import '../../styles/table.css';

const PictureForm = later(() => import('./PictureForm'));
const AlbumDialog = later(() => import('./AlbumDialog'));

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

type Naming = { album?: Album; moving?: readonly OpenPicture[] };

/** The open album stands in the history, never in the address: its id comes from what only DM roles read */
const openedAlbum = (): string | null => {
  const state: unknown = window.history.state;
  return isObject(state) && isUuid(state.pictureAlbum) ? state.pictureAlbum : null;
};

function Gallery({ context, table, reload, lang }: { context: Opened; table: LoadedTable; reload: () => Promise<void>; lang: Locale }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation;
  const { pictures, queue } = table;
  const stored = table.albums ?? NO_ALBUMS;
  const actions = useActions(context, pictures, t, reload);
  const adding = useAdding(context, reload);
  const { ask, bar } = useConfirmation(dictionary.ui.cancel);
  const [edited, setEdited] = useState<OpenPicture | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const [albumId, setAlbumId] = useState(openedAlbum);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const places = useMemo(() => sorted(stored, pictures), [stored, pictures]);
  const open = places.albums.find(({ album }) => album.id === albumId) ?? null;
  const found = useMemo(() => (query.trim() ? searched(places, query) : null), [places, query]);
  const shownId = table.stage?.shown?.id;
  const waiting = actions.busy !== null;

  useEffect(() => {
    const back = () => {
      setAlbumId(openedAlbum());
      setChosen(null);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const openAlbum = (id: string) => {
    const state: unknown = window.history.state;
    window.history.pushState({ ...(isObject(state) ? state : {}), pictureAlbum: id }, '');
    setAlbumId(id);
    setQuery('');
    setChosen(null);
    window.scrollTo({ top: 0 });
  };
  const leaveAlbum = () => {
    if (openedAlbum()) window.history.back();
    else setAlbumId(null);
  };
  const dropping = (event: React.DragEvent) => event.dataTransfer.types.includes('Files');

  const inView = found ? found.pictures : open ? open.pictures : places.loose;
  const stacks = found ? found.albums : open ? [] : places.albums;
  // Only what is still there and in sight counts as chosen
  const selection = chosen ? inView.filter(({ id }) => chosen.has(id)) : [];
  const choose = (id: string) =>
    setChosen((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const place = async (moving: readonly OpenPicture[], target: string | null) => {
    setNaming(null);
    await actions.place(moving, target);
    setChosen(null);
  };
  const name = async (text: string) => {
    if (!naming) return;
    const { album, moving } = naming;
    setNaming(null);
    if (album) return actions.albums((before) => renamed(before, album.id, text), t.gallery.albumSaved);
    const id = uuidV7();
    await actions.albums((before) => movedTo(withAlbum(before, id, text), moving?.map((picture) => picture.id) ?? [], id), t.gallery.albumSaved);
    setChosen(null);
  };
  const card: CardActions = {
    show: (picture, once) => void actions.show(picture, once),
    enqueue: (picture) => void actions.enqueue([picture]),
    unqueue: (picture) => void actions.unqueue(picture),
    move: (picture) => setNaming({ moving: [picture] }),
    takeOut: (picture) => void place([picture], null),
    edit: setEdited,
    remove: (picture) => ask({ key: picture.id, text: t.removeAsk, label: t.remove, run: () => actions.remove([picture]) }),
  };

  const addButton = (
    <Button variant="secondary" icon="image" disabled={adding.active} onClick={() => input.current?.click()}>
      {t.gallery.add}
    </Button>
  );
  const selectButton = inView.length > 0 && !chosen && (
    <Button variant="ghost" icon="check-square" onClick={() => setChosen(new Set())}>
      {t.gallery.select}
    </Button>
  );
  const nothing = pictures.length === 0 && places.albums.length === 0;
  return (
    <div
      className="realm-collection"
      data-over={over || undefined}
      onDragOver={(event) => {
        if (!dropping(event)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false);
      }}
      onDrop={(event) => {
        if (!dropping(event)) return;
        event.preventDefault();
        setOver(false);
        void adding.add([...event.dataTransfer.files], open?.album.id ?? null);
      }}
    >
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // The same files can be chosen again
          event.target.value = '';
          void adding.add(files, open?.album.id ?? null);
        }}
      />
      {over && <p className="realm-collection__drop">{t.gallery.drop}</p>}
      {nothing ? (
        <KeyEmpty
          size="stage"
          art="empty-world"
          needs="dm"
          rows={['scene_picture', 'picture_albums']}
          title={t.empty.picturesTitle}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" icon="image" disabled={adding.active} onClick={() => input.current?.click()}>
                {t.gallery.add}
              </Button>
            </div>
          }
        >
          {t.empty.picturesText}
        </KeyEmpty>
      ) : (
        <>
          {open && !found && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button variant="ghost" size="sm" icon="arrow-left" onClick={leaveAlbum}>
                {t.gallery.back}
              </Button>
              <h2 className="min-w-0 wrap-anywhere text-xl font-bold text-heading">
                {open.album.name} <span className="text-sm font-normal text-fg-muted">{counted(t.gallery.count, open.pictures.length, lang)}</span>
              </h2>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {addButton}
                {selectButton}
                <ActionMenu
                  label={formatMessage(t.actionsFor, { line: open.album.name })}
                  busy={actions.busy === 'albums'}
                  items={[
                    { id: 'rename', label: t.gallery.rename, icon: 'pencil', onSelect: () => setNaming({ album: open.album }) },
                    {
                      id: 'delete',
                      label: t.gallery.deleteAlbum,
                      icon: 'trash',
                      tone: 'danger',
                      separated: true,
                      onSelect: () =>
                        ask({
                          key: open.album.id,
                          text: t.gallery.deleteAlbumAsk,
                          label: t.gallery.deleteAlbum,
                          run: async () => {
                            await actions.albums((before) => withoutAlbum(before, open.album.id), t.gallery.albumDeleted);
                            leaveAlbum();
                          },
                        }),
                    },
                  ]}
                />
              </div>
              {bar(open.album.id)}
            </div>
          )}
          {(!open || found) && (
            <div className="flex flex-wrap items-center gap-2">
              <SearchField className="min-w-0 flex-[1_1_18rem]" label={t.gallery.search} placeholder={t.gallery.search} hideLabel clearLabel={t.gallery.clearSearch} value={query} onChange={setQuery} />
              {addButton}
              {table.albums && (
                <Button variant="secondary" icon="folder" onClick={() => setNaming({})}>
                  {t.gallery.newAlbum}
                </Button>
              )}
              {selectButton}
            </div>
          )}
        </>
      )}
      <AddingStatus adding={adding} lang={lang} t={t} />
      {!table.albums && <Alert tone="warning">{t.gallery.unreadable}</Alert>}
      {stacks.length > 0 && (
        <section className="space-y-3">
          <Counted title={t.gallery.albums} count={stacks.length} />
          <ul className="realm-table-gallery">
            {stacks.map(({ album, pictures: inside }) => (
              <AlbumStack key={album.id} album={album} pictures={inside} onOpen={() => openAlbum(album.id)} lang={lang} t={t} />
            ))}
          </ul>
        </section>
      )}
      {inView.length > 0 && (
        <section className="space-y-3">
          {(found || stacks.length > 0) && <Counted title={found ? t.gallery.found : t.gallery.loose} count={inView.length} />}
          <ul className="realm-table-gallery">
            {inView.map((picture) => (
              <PictureCard
                key={picture.id}
                picture={picture}
                shown={picture.id === shownId}
                queued={queue.items.includes(picture.id)}
                inAlbum={!places.loose.includes(picture)}
                waiting={waiting}
                busy={actions.busy === picture.id}
                chosen={chosen && chosen.has(picture.id)}
                onChoose={() => choose(picture.id)}
                actions={card}
                t={t}
              >
                {bar(picture.id)}
              </PictureCard>
            ))}
          </ul>
        </section>
      )}
      {open && !found && open.pictures.length === 0 && <p className="text-sm text-fg-muted">{t.gallery.empty}</p>}
      {found && stacks.length + inView.length === 0 && (
        <p className="text-sm text-fg-muted" role="status">
          {t.gallery.nothingFound}
        </p>
      )}
      {chosen && (
        <div className="realm-collection__bar" role="toolbar" aria-label={t.gallery.bar}>
          {bar('many') ?? (
            <>
              <p className="mr-auto text-sm font-semibold text-fg" aria-live="polite">
                {counted(t.gallery.selected, selection.length, lang)}
              </p>
              <Button variant="ghost" size="sm" onClick={() => setChosen(new Set(inView.map(({ id }) => id)))}>
                {t.gallery.selectAll}
              </Button>
              {table.albums && (
                <Button variant="secondary" size="sm" icon="folder" disabled={waiting || selection.length === 0} onClick={() => setNaming({ moving: selection })}>
                  {t.gallery.moveShort}
                </Button>
              )}
              <Button variant="secondary" size="sm" icon="plus" disabled={waiting || selection.length === 0} onClick={() => void actions.enqueue(selection).then(() => setChosen(null))}>
                {t.enqueue}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon="trash"
                tone="danger-hover"
                busy={actions.busy === 'many'}
                disabled={waiting || selection.length === 0}
                onClick={() => ask({ key: 'many', text: counted(t.gallery.removeManyAsk, selection.length, lang), label: t.remove, run: () => actions.remove(selection).then(() => setChosen(null)) })}
              >
                {t.remove}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setChosen(null)}>
                {t.gallery.done}
              </Button>
            </>
          )}
        </div>
      )}
      {!nothing && !open && !found && <PictureSpace campaignId={context.campaignId} pictures={pictures} adding={adding.active} lang={lang} t={t} />}
      {edited && <PictureForm lang={lang} context={context} previous={edited} onClose={() => setEdited(null)} onSaved={reload} />}
      {naming && (
        <AlbumDialog
          lang={lang}
          album={naming.album}
          moving={naming.moving && { albums: stored.albums, from: commonAlbum(stored, naming.moving), onMove: (target) => void place(naming.moving ?? [], target) }}
          full={stored.albums.length >= ALBUM_LIMITS.albums}
          onClose={() => setNaming(null)}
          onName={(text) => void name(text)}
        />
      )}
    </div>
  );
}

/** The album all of them stand in; null when they come from several places or from none */
function commonAlbum(albums: AlbumsPayload, pictures: readonly OpenPicture[]): string | null {
  const ids = new Set(pictures.map(({ id }) => albumOf(albums, id)?.id ?? null));
  return ids.size === 1 ? ([...ids][0] ?? null) : null;
}

const Counted = ({ title, count }: { title: string; count: number }) => (
  <h2 className="text-xs font-semibold uppercase tracking-wider text-fg-secondary">
    {title} <span className="font-normal text-fg-muted">{count}</span>
  </h2>
);
