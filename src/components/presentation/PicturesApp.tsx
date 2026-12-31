/**
 * "Albums" (plans 07b and 20261229_plan_picture_albums.md; redesign, stage 8):
 * the DM's collection of pictures. Wide windows show the albums beside the
 * pictures of the open one, phones first the albums and then one of them.
 * Players see a picture once it is shown.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import ModuleNew from '../base/ModuleNew';
import SearchField from '../base/SearchField';
import HeaderPart from '../campaign/workspace/HeaderPart';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import IdentityGate from '../identity/IdentityGate';
import { useWide } from '../../lib/ui/useWide';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/identity';
import '../../i18n/parts/presentation';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { Identity } from '../../lib/crypto/identity';
import { ALBUM_LIMITS, albumOf, movedTo, NO_ALBUMS, renamed, searched, sorted, withAlbum, withoutAlbum, type Album, type AlbumsPayload } from '../../lib/presentation/albums';
import type { Opened, OpenPicture } from '../../lib/presentation/store';
import { formatBytes } from '../../lib/storage/quota';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import AddingStatus from './AddingStatus';
import AlbumStack, { AlbumList, type Shelf } from './AlbumStack';
import { counted } from '../../lib/ui/counted';
import { keepOpened, LOOSE, openedAlbum, showAlbumOnTable } from './openedAlbum';
import PictureCard from './PictureCard';
import PictureSpace, { usePictureFiles } from './PictureSpace';
import { useActions } from './useActions';
import { useAdding } from './useAdding';
import { useTable, type LoadedTable } from './useTable';
import '../../styles/table.css';

const ConfirmDialog = later(() => import('../base/ConfirmDialog'));
const PictureForm = later(() => import('./PictureForm'));
const AlbumDialog = later(() => import('./AlbumDialog'));

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  tableHref: string;
}

export default function PicturesApp(props: Props) {
  return (
    <IdentityGate userId={props.userId} labels={getTranslations(props.lang).identity}>
      {(identity) => <Pictures {...props} identity={identity} />}
    </IdentityGate>
  );
}

function Pictures({ campaignId, identity, lang, tableHref }: Props & { identity: Identity }) {
  const t = getTranslations(lang).presentation;
  const { context, table, failed, reload } = useTable(campaignId, identity, true);
  const waiting = useDelayedFlag(!table && !failed);
  if (table && context) return <Gallery context={context} table={table} reload={reload} lang={lang} tableHref={tableHref} />;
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
type Asking = { title: string; text: string; label: string; run: () => Promise<void> };

function Gallery({ context, table, reload, lang, tableHref }: { context: Opened; table: LoadedTable; reload: () => Promise<void>; lang: Locale; tableHref: string }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation;
  const { pictures, queue } = table;
  const stored = table.albums ?? NO_ALBUMS;
  const actions = useActions(context, pictures, t, reload);
  const adding = useAdding(context, reload);
  const space = usePictureFiles(context.campaignId, pictures.length, adding.active);
  const wide = useWide();
  const [edited, setEdited] = useState<string | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [albumId, setAlbumId] = useState(openedAlbum);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const places = useMemo(() => sorted(stored, pictures), [stored, pictures]);
  const found = useMemo(() => (query.trim() ? searched(places, query) : null), [places, query]);
  const shelfOf = ({ album, pictures: inside }: { album: Album; pictures: OpenPicture[] }): Shelf => ({ id: album.id, name: album.name, pictures: inside });
  const shelves: Shelf[] = [...places.albums.map(shelfOf), ...(places.loose.length > 0 || places.albums.length === 0 ? [{ id: LOOSE, name: t.gallery.loose, pictures: places.loose }] : [])];
  // One shelf alone is open at once; phones otherwise choose first
  const open = shelves.find(({ id }) => id === albumId) ?? (wide || shelves.length === 1 ? shelves[0] : null);
  const album = stored.albums.find(({ id }) => id === open?.id);
  const shownId = table.stage?.shown?.id;
  const waiting = actions.busy !== null;

  const nobody = () => setChosen(new Set());
  useEffect(() => {
    const back = () => {
      setAlbumId(openedAlbum());
      setChosen(new Set());
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const openAlbum = (id: string) => {
    // Beside the list it is a choice, on phones a page to come back from
    keepOpened(id, wide ? 'replace' : 'push');
    if (!wide) window.scrollTo({ top: 0 });
    setAlbumId(id);
    setQuery('');
    nobody();
  };
  const leaveAlbum = () => {
    if (!wide && openedAlbum()) window.history.back();
    else setAlbumId(null);
  };
  const dropping = (event: React.DragEvent) => event.dataTransfer.types.includes('Files');

  const inView = found ? found.pictures : (open?.pictures ?? []);
  // Only what is still there and in sight counts as chosen
  const selection = inView.filter(({ id }) => chosen.has(id));
  const choose = (id: string) =>
    setChosen((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const place = async (moving: readonly OpenPicture[], target: string | null) => {
    setNaming(null);
    await actions.place(moving, target);
    nobody();
  };
  const name = async (text: string) => {
    if (!naming) return;
    const { album: old, moving } = naming;
    setNaming(null);
    if (old) return actions.albums((before) => renamed(before, old.id, text), t.gallery.albumSaved);
    const id = uuidV7();
    await actions.albums((before) => movedTo(withAlbum(before, id, text), moving?.map((picture) => picture.id) ?? [], id), t.gallery.albumSaved);
    nobody();
  };
  const askRemove = (gone: readonly OpenPicture[]) =>
    setAsking({ title: counted(t.gallery.removeTitle, gone.length, lang), text: counted(t.gallery.removeText, gone.length, lang), label: t.removeFinal, run: () => actions.remove(gone).then(nobody) });
  /** The first lies on the table, the others follow in the queue */
  const showAll = async ([first, ...rest]: readonly OpenPicture[]) => {
    if (!first) return;
    await actions.show(first);
    if (rest.length > 0) await actions.enqueue(rest);
    nobody();
  };

  const nothing = pictures.length === 0 && places.albums.length === 0;
  const addButton = (
    <Button variant="primary" className="w-full" disabled={adding.active} onClick={() => input.current?.click()}>
      {t.gallery.add}
    </Button>
  );
  const none = waiting || selection.length === 0;
  const chooseAll = () => setChosen(new Set(inView.map(({ id }) => id)));
  const enqueueChosen = () => void actions.enqueue(selection).then(nobody);
  const moveChosen = () => setNaming({ moving: selection });
  const picked = pictures.find(({ id }) => id === edited);
  const count = counted(t.gallery.count, pictures.length, lang);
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
        void adding.add([...event.dataTransfer.files], album?.id ?? null);
      }}
    >
      <HeaderPart place="line">{nothing ? t.gallery.intro : space ? formatMessage(t.gallery.room, { pictures: count, used: formatBytes(space.used, lang), limit: formatBytes(space.limit, lang) }) : count}</HeaderPart>
      {!nothing && (
        <HeaderPart place="actions">
          <SearchField
            className="min-w-0 flex-1 basis-52"
            label={t.gallery.search}
            placeholder={t.gallery.search}
            hideLabel
            clearLabel={t.gallery.clearSearch}
            value={query}
            onChange={(text) => {
              setQuery(text);
              nobody();
            }}
          />
          {table.albums && (
            <Button variant="ghost" icon="plus" onClick={() => setNaming({})}>
              {t.gallery.newAlbum}
            </Button>
          )}
          <div className="max-lg:hidden">{addButton}</div>
        </HeaderPart>
      )}
      {/* While pictures are chosen, what to do with them stands there */}
      {!nothing && selection.length === 0 && <ModuleNew>{addButton}</ModuleNew>}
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
          void adding.add(files, album?.id ?? null);
        }}
      />
      {over && <p className="realm-collection__drop">{t.gallery.drop}</p>}
      <AddingStatus adding={adding} lang={lang} t={t} />
      {!table.albums && <Alert tone="warning">{t.gallery.unreadable}</Alert>}
      {nothing ? (
        <KeyEmpty size="stage" art="empty-world" needs="dm" rows={['scene_picture', 'picture_albums']} title={t.empty.picturesTitle} action={addButton}>
          {t.empty.picturesText}
        </KeyEmpty>
      ) : (
        <div className="realm-collection__desk" data-alone={!wide || shelves.length === 1 || undefined}>
          {wide && shelves.length > 1 && <AlbumList shelves={shelves} openId={found ? null : (open?.id ?? null)} onOpen={openAlbum} lang={lang} t={t} />}
          <div className="min-w-0 space-y-4">
            {found && found.albums.length > 0 && (
              <ul className="realm-table-gallery" data-albums>
                {found.albums.map(shelfOf).map((shelf) => (
                  <AlbumStack key={shelf.id} shelf={shelf} onOpen={() => openAlbum(shelf.id)} lang={lang} t={t} />
                ))}
              </ul>
            )}
            {found && found.albums.length + inView.length === 0 && (
              <p className="text-sm text-fg-secondary" role="status">
                {t.gallery.nothingFound}
              </p>
            )}
            {!found && !open && (
              <ul className="realm-table-gallery" data-albums>
                {shelves.map((shelf) => (
                  <AlbumStack key={shelf.id} shelf={shelf} onOpen={() => openAlbum(shelf.id)} lang={lang} t={t} />
                ))}
              </ul>
            )}
            {(inView.length > 0 || (open && !found)) && (
              <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
                {!found && !wide && shelves.length > 1 && (
                  <Button variant="ghost" icon="arrow-left" aria-label={t.gallery.back} title={t.gallery.back} className="-ml-3" onClick={leaveAlbum} />
                )}
                <h2 className="realm-table-heading min-w-0 wrap-anywhere">{found ? t.gallery.found : open?.name}</h2>
                <span className="text-xs text-fg-secondary">{counted(t.gallery.count, inView.length, lang)}</span>
                {album && !found && (
                  <span className="ml-auto flex items-center gap-1">
                    {open && open.pictures.length > 0 && (
                      <Button variant="ghost" icon="eye" onClick={() => showAlbumOnTable(context.campaignId, album.id, tableHref)}>
                        {t.gallery.showAlbum}
                      </Button>
                    )}
                    <ActionMenu
                      label={formatMessage(t.actionsFor, { line: album.name })}
                      busy={actions.busy === 'albums'}
                      items={[
                        { id: 'rename', label: t.gallery.rename, icon: 'pencil', onSelect: () => setNaming({ album }) },
                        {
                          id: 'delete',
                          label: t.gallery.deleteAlbum,
                          icon: 'trash',
                          tone: 'danger',
                          separated: true,
                          onSelect: () =>
                            setAsking({
                              title: t.gallery.deleteAlbumTitle,
                              text: t.gallery.deleteAlbumText,
                              label: t.gallery.deleteAlbum,
                              run: async () => {
                                await actions.albums((before) => withoutAlbum(before, album.id), t.gallery.albumDeleted);
                                leaveAlbum();
                              },
                            }),
                        },
                      ]}
                    />
                  </span>
                )}
              </div>
            )}
            {inView.length > 0 && (
              <ul className="realm-table-gallery">
                {inView.map((picture) => (
                  <PictureCard key={picture.id} picture={picture} shown={picture.id === shownId} queued={queue.items.includes(picture.id)} chosen={chosen.has(picture.id)} onChoose={() => choose(picture.id)} onOpen={() => setEdited(picture.id)} t={t} />
                ))}
              </ul>
            )}
            {open && !found && open.pictures.length === 0 && <p className="text-sm text-fg-secondary">{t.gallery.empty}</p>}
            {selection.length > 0 && (
              <div className="realm-collection__bar" role="toolbar" aria-label={t.gallery.bar}>
                <p className="mr-auto text-sm font-semibold" aria-live="polite">
                  {counted(t.gallery.selected, selection.length, lang)}
                </p>
                {wide ? (
                  <>
                    {selection.length < inView.length && (
                      <Button variant="ghost" size="sm" onClick={chooseAll}>
                        {t.gallery.selectAll}
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={nobody}>
                      {t.gallery.selectNone}
                    </Button>
                    <Button variant="ghost" size="sm" icon="eye" disabled={none} onClick={() => void showAll(selection)}>
                      {t.gallery.toTable}
                    </Button>
                    <Button variant="ghost" size="sm" icon="plus" disabled={none} onClick={enqueueChosen}>
                      {t.enqueue}
                    </Button>
                    {table.albums && (
                      <Button variant="ghost" size="sm" icon="folder" disabled={none} onClick={moveChosen}>
                        {t.gallery.moveShort}
                      </Button>
                    )}
                    <Button variant="danger" size="sm" busy={actions.busy === 'many'} disabled={none} onClick={() => askRemove(selection)}>
                      {t.remove}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button variant="primary" size="sm" disabled={none} onClick={() => void showAll(selection)}>
                      {t.gallery.toTable}
                    </Button>
                    <ActionMenu
                      label={t.gallery.bar}
                      busy={actions.busy === 'many'}
                      items={[
                        ...(selection.length < inView.length ? [{ id: 'all', label: t.gallery.selectAll, icon: 'check' as const, onSelect: chooseAll }] : []),
                        { id: 'none', label: t.gallery.selectNone, icon: 'close', onSelect: nobody },
                        { id: 'enqueue', label: t.enqueue, icon: 'plus', disabled: none, onSelect: enqueueChosen },
                        ...(table.albums ? [{ id: 'move', label: t.gallery.moveShort, icon: 'folder' as const, disabled: none, onSelect: moveChosen }] : []),
                        { id: 'remove', label: t.remove, icon: 'trash', tone: 'danger', separated: true, disabled: none, onSelect: () => askRemove(selection) },
                      ]}
                    />
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {!nothing && space && (wide || !open || shelves.length === 1) && !found && <PictureSpace space={space} pictures={pictures} lang={lang} t={t} />}
      {picked && (
        <PictureForm
          key={picked.id}
          lang={lang}
          context={context}
          previous={picked}
          onClose={() => setEdited(null)}
          onSaved={reload}
          own={{
            shown: picked.id === shownId,
            queued: queue.items.includes(picked.id),
            onUnqueue: () => void actions.unqueue(picked),
            onEnqueue: () => void actions.enqueue([picked]),
            onMove: table.albums
              ? () => {
                  setEdited(null);
                  setNaming({ moving: [picked] });
                }
              : undefined,
            onRemove: () => {
              setEdited(null);
              askRemove([picked]);
            },
          }}
        />
      )}
      {asking && (
        <ConfirmDialog
          open
          title={asking.title}
          keepLabel={t.keep}
          label={asking.label}
          closeLabel={t.keep}
          onClose={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            void asking.run();
          }}
        >
          {asking.text}
        </ConfirmDialog>
      )}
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
