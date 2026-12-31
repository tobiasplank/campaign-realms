/**
 * "On the table" (plan 07b, step 1): what the DM shows, the same for
 * everyone. DM roles have the queue or an album beside it, everyone the full
 * screen and what was shown today. While nothing is presented the painting of
 * the page's head is the stage, and the sign hangs on its beam (`realm-table-bare`
 * makes the room, table.css).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import Tabs, { tabPanelProps } from '../base/Tabs';
import { later } from '../base/Later';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/identity';
import '../../i18n/parts/presentation';
import type { Identity } from '../../lib/crypto/identity';
import { beside, NO_ALBUMS, sorted, titleOf } from '../../lib/presentation/albums';
import { dropLeftFiles } from '../../lib/presentation/mapFiles';
import type { PaperPiece } from '../../lib/presentation/paper';
import { agreedTo } from '../../lib/presentation/sheet';
import { nextInQueue, shownToday } from '../../lib/presentation/stage';
import type { Opened } from '../../lib/presentation/store';
import { counted } from '../../lib/ui/counted';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import HeaderPart from '../campaign/workspace/HeaderPart';
import { useWide } from '../../lib/ui/useWide';
import AlbumBeside from './AlbumBeside';
import type { PaperAreas, PresentPaper } from './loadPapers';
import { albumBesideTable, keepOpened } from './openedAlbum';
import PageButtons from './PageButtons';
import PictureList from './PictureList';
import { mapRow, nameOfRow, paperRow, pictureRow, type MapRow, type PaperRow, type TableRow } from './rows';
import StageView, { shownWords } from './StageView';
import { FullTable } from './TableScreen';
import TableSign from './TableSign';
import { useActions } from './useActions';
import { useMaps, usePapers } from './useLoaded';
import { useTable, type LoadedTable } from './useTable';
import { useViewers } from './useViewers';
import '../../styles/table.css';

const TodayDialog = later(() => import('./TodayDialog'));
const PresentDialog = later(() => import('./PresentDialog'));
const AskShow = later(() => import('./AskShow'));
const MapNews = later(() => import('./MapNews'));

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Its title, which the server knows */
  campaign: string;
  isDm: boolean;
  /** The second screen: this page without controls */
  screenHref: string;
  picturesHref: string;
  /** What can be presented besides pictures: the modules that are on */
  areas: PaperAreas & { maps: boolean };
}

export default function TableApp(props: Props) {
  return (
    <IdentityGate userId={props.userId} labels={getTranslations(props.lang).identity}>
      {(identity) => <Table {...props} identity={identity} />}
    </IdentityGate>
  );
}

function Table(props: Props & { identity: Identity }) {
  const { campaignId, identity, isDm, lang } = props;
  const t = getTranslations(lang).presentation;
  const { context, table, failed, reload } = useTable(campaignId, identity, isDm);
  const names = useViewers(campaignId);
  const waiting = useDelayedFlag(!table && !failed);
  const [full, setFull] = useState(false);
  const [today, setToday] = useState(false);
  const wide = useWide();

  const stage = table?.stage ?? null;
  const shown = stage?.shown ?? null;
  const earlier = useMemo(() => (stage && table ? shownToday(stage, table.session, new Date()) : []), [stage, table]);
  const line = !stage ? null : isDm ? viewersLine(names, t, lang) : shown ? t.line.shown : t.line.waiting;

  if (!table || !context) {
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
  if (!stage) return <Alert tone="info">{t.locked}</Alert>;

  const tools = (
    <>
      {isDm && (
        <a className="realm-table-tv realm-btn realm-btn--ghost" href={props.screenHref} target="_blank" rel="noopener" title={t.screenHint}>
          <Icon name="monitor" />
          {t.screen}
        </a>
      )}
      {shown && (
        <Button variant="ghost" icon="maximize" onClick={() => setFull(true)}>
          {t.fullscreen}
        </Button>
      )}
      {earlier.length > 0 && (
        <Button variant="ghost" icon="history" onClick={() => setToday(true)}>
          {formatMessage(t.todayCount, { count: earlier.length })}
        </Button>
      )}
    </>
  );
  const view = shown ? <StageView piece={shown} lang={lang} /> : <TableSign title={t.empty.title} text={isDm ? t.empty.dmText : t.empty.playerText} />;

  return (
    <>
      {line && <HeaderPart place="line">{line}</HeaderPart>}
      <p className="sr-only" aria-live="polite">
        {shown ? shownWords(shown, lang) : t.line.nothing}
      </p>
      {isDm ? (
        <DmTable context={context} table={table} reload={reload} t={t} lang={lang} picturesHref={props.picturesHref} tools={tools} wide={wide} areas={props.areas}>
          {view}
        </DmTable>
      ) : (
        <div className={shown ? 'space-y-6' : 'realm-table-bare'}>
          {view}
          {shown && wide ? <HeaderPart place="actions">{tools}</HeaderPart> : (shown || earlier.length > 0) && <div className="realm-table-tools">{tools}</div>}
        </div>
      )}
      {full && <FullTable piece={shown} campaign={props.campaign} lang={lang} onClose={() => setFull(false)} />}
      {today && <TodayDialog pieces={earlier} lang={lang} onClose={() => setToday(false)} dm={isDm ? { context, shownId: shown?.id ?? null, reload } : null} />}
    </>
  );
}

type Texts = ReturnType<typeof getTranslations>['presentation'];

function viewersLine(names: string[] | null, t: Texts, lang: Locale): string | null {
  if (!names) return null;
  if (names.length === 0) return t.line.nobody;
  const template = t.line.viewers[new Intl.PluralRules(lang).select(names.length) === 'one' ? 'one' : 'other'];
  return formatMessage(template, { names: new Intl.ListFormat(lang).format(names) });
}

interface DmProps {
  context: Opened;
  table: LoadedTable;
  reload: () => Promise<void>;
  t: Texts;
  lang: Locale;
  picturesHref: string;
  /** Screens and what was shown today: in the head of the page, on phones below the picture, below the stage while it is empty */
  tools: React.ReactNode;
  wide: boolean;
  areas: PaperAreas & { maps: boolean };
  /** The sign, while nothing is presented */
  children: React.ReactNode;
}

const TABS = 'table-beside';

/** "Show {line}" on one line: a long title ends in dots, the words around it stay whole in every language */
function NamedLabel({ template, name }: { template: string; name: string }) {
  const [before, after = ''] = template.split('{line}');
  return (
    <span className="flex min-w-0" title={formatMessage(template, { line: name })}>
      <span className="shrink-0 whitespace-pre">{before}</span>
      <span className="min-w-0 truncate">{name}</span>
      <span className="shrink-0 whitespace-pre">{after}</span>
    </span>
  );
}

function DmTable({ context, table, reload, t, lang, picturesHref, tools, wide, areas, children }: DmProps) {
  const { pictures, queue } = table;
  const [picking, setPicking] = useState(false);
  /** Shown to everyone only after the DM said so */
  const [asking, setAsking] = useState<{ row: PaperRow | MapRow; page: number; version?: string; turning?: PaperPiece } | null>(null);
  const shown = table.stage?.shown ?? null;
  const onlyPictures = (!shown || shown.type === 'picture') && queue.items.every((id) => pictures.some((picture) => picture.id === id));
  const papers = usePapers(context, areas, picking || !onlyPictures, lang);
  const maps = useMaps(context, areas.maps, picking || !onlyPictures, lang);
  const actions = useActions(context, pictures, t, reload, papers, maps);
  /** On the table a map has an id of its own, which tells players nothing */
  const lyingMap = shown?.type === 'map' ? (maps.list?.find(({ stageIds }) => stageIds.includes(shown.id)) ?? null) : null;
  const shownId = lyingMap?.id ?? shown?.id ?? null;
  const byId = useMemo(() => new Map<string, TableRow>([...pictures.map(pictureRow), ...(papers.list ?? []).map(paperRow), ...(maps.list ?? []).map(mapRow)].map((row) => [row.id, row])), [pictures, papers.list, maps.list]);
  const waiting = queue.items.map((id) => byId.get(id)).filter((row): row is TableRow => row !== undefined);
  const at = waiting.findIndex(({ id }) => id === shownId);
  const busy = actions.busy !== null;

  // A page that closed while it drew a map may have left its picture behind
  const shownFile = shown?.type === 'map' ? shown.image.path : null;
  const tidied = useRef(false);
  useEffect(() => {
    if (tidied.current) return;
    tidied.current = true;
    void dropLeftFiles(context.campaignId, shownFile);
  }, [context.campaignId, shownFile]);

  const [albumId, setAlbumId] = useState(() => albumBesideTable(context.campaignId));
  const albums = useMemo(() => sorted(table.albums ?? NO_ALBUMS, pictures).albums.filter((entry) => entry.pictures.length > 0), [table.albums, pictures]);
  const open = albums.find(({ album }) => album.id === albumId) ?? null;
  const openAlbum = (id: string | null) => {
    keepOpened(id, 'replace');
    setAlbumId(id);
  };
  // After a pause with something else on the table, leafing goes on where it stopped
  const [last, setLast] = useState<string | null>(null);
  if (shownId !== last && open?.pictures.some(({ id }) => id === shownId)) setLast(shownId);
  const around = open && beside(open.pictures.map(({ id }) => id), last);
  const started = open !== null && open.pictures.some(({ id }) => id === last);
  const showRow = async (row: TableRow, { page = 0, version }: { page?: number; version?: string } = {}) => {
    if (row.picture) await actions.show(row.picture);
    else {
      if (row.map && row.map.versions.length === 0) return showToast(t.map.nothing, 'warning');
      const { open: free } = row.paper ?? row.map;
      if (!free || !(await (row.map ? actions.presentMap(row, row.map.versions[0].stageId, false) : actions.present(row, page, null)))) return setAsking({ row, page, version });
    }
    setPicking(false);
  };
  const lying = shown?.type === 'paper' ? (papers.list?.find(({ id }) => id === shown.id) ?? null) : null;
  const turn = async (piece: PaperPiece, paper: PresentPaper, page: number) => {
    if (!busy && !(await actions.turn(piece, page, null))) setAsking({ row: paperRow(paper), page, turning: piece });
  };
  /** As it is now: its seal may have been broken since the question came up */
  const current = asking && byId.get(asking.row.id);
  const asked = asking && (current && !current.picture ? current : asking.row);
  const agree = async (version?: string) => {
    if (!asking || !asked) return;
    if (asked.map) {
      if (!version || !(await actions.presentMap(asked, version, true))) return;
    } else {
      const agreed = agreedTo(asked.paper.sheet);
      if (!(await (asking.turning ? actions.turn(asking.turning, asking.page, agreed) : actions.present(asked, asking.page, agreed)))) return;
    }
    setAsking(null);
    setPicking(false);
  };
  const leaf = (row: TableRow | undefined) => {
    if (row && !busy) void showRow(row);
  };

  const next = byId.get((around ? around.next : nextInQueue(queue, shownId, (id) => byId.has(id))) ?? '');
  const previous = around ? byId.get(around.previous ?? '') : at > 0 ? waiting[at - 1] : undefined;
  const name = next && (next.picture ? titleOf(next.picture.payload) : nameOfRow(next, t));
  const nextLabel = around ? (started ? t.album.next : t.album.first) : name ? <NamedLabel template={t.showNext} name={name} /> : t.next;
  const bare = shown === null;
  // The buttons stand elsewhere once something is shown: who used one of them goes on from here
  const desk = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    // The page itself opens where it begins
    if (!opened.current) opened.current = true;
    else if (!picking && !asking && document.activeElement === document.body) desk.current?.focus({ preventScroll: true });
  }, [bare, picking, asking]);
  const goesOn = !bare && (next !== undefined || around !== null);
  const present = (
    <Button variant={goesOn ? 'ghost' : 'primary'} icon={goesOn ? 'image' : undefined} onClick={() => setPicking(true)}>
      {t.present.title}
    </Button>
  );
  return (
    <div ref={desk} tabIndex={-1} className={bare ? 'realm-table-desk realm-table-bare' : 'realm-table-desk'}>
      {bare ? (
        children
      ) : (
        <div className="realm-table-desk__stage">
          {shown.type === 'map' ? <StageView piece={shown} lang={lang} onAim={(part) => void actions.aim(shown, part)} /> : children}
          {shown.type === 'map' && maps.list && !maps.unclear.includes(shown.id) && <MapNews piece={shown} map={lyingMap} busy={busy} t={t} onRenew={(row, stageId) => void actions.renewMap(row, stageId)} />}
          {shown.type === 'paper' && lying && <PageButtons page={shown.page} count={shown.count} t={t} onTurn={(page) => void turn(shown, lying, page)} />}
          {wide && (
            <HeaderPart place="actions">
              {goesOn && present}
              {tools}
            </HeaderPart>
          )}
          <div className="realm-table-tools">
            {/* Leafing buttons are never disabled: they would lose the focus, and it goes on with the same key */}
            {(previous || (around && started)) && (
              <Button variant="ghost" icon="arrow-left" aria-disabled={!previous || undefined} onClick={() => leaf(previous)}>
                {t.album.previous}
              </Button>
            )}
            <Button variant="ghost" icon="eye-off" busy={actions.busy === 'table'} disabled={busy} onClick={() => void actions.clear()}>
              {t.clear}
            </Button>
            {!wide && goesOn && present}
            {!wide && tools}
            <span className="realm-table-next">
              {goesOn ? (
                <Button variant="primary" aria-disabled={!next || undefined} onClick={() => leaf(next)}>
                  {nextLabel}
                </Button>
              ) : (
                present
              )}
            </span>
          </div>
        </div>
      )}
      <section aria-labelledby={albums.length > 0 ? undefined : 'table-queue'} aria-label={albums.length > 0 ? t.album.beside : undefined} className="realm-table-desk__queue">
        {bare && !wide && <div className="realm-table-tools">{tools}</div>}
        <div className="realm-table-desk__head">
          {albums.length > 0 ? (
            <Tabs
              idPrefix={TABS}
              label={t.album.beside}
              value={open ? 'album' : 'queue'}
              onChange={(side) => openAlbum(side === 'album' ? ((open ?? albums[0])?.album.id ?? null) : null)}
              tabs={[
                { id: 'queue', label: t.queue },
                { id: 'album', label: t.album.label },
              ]}
            />
          ) : (
            <h2 id="table-queue" className="realm-table-heading">
              {t.queue}
            </h2>
          )}
          {bare && (
            <div className="realm-table-tools">
              {wide && tools}
              <span className="realm-table-next">{present}</span>
            </div>
          )}
        </div>
        <div {...(albums.length > 0 ? tabPanelProps(TABS, open ? 'album' : 'queue', true) : {})} className="space-y-3">
          {open ? (
            <AlbumBeside albums={albums} open={open} onOpen={openAlbum} queue={queue} shownId={shownId} nextId={goesOn ? (next?.id ?? null) : null} actions={actions} t={t} count={counted(t.gallery.count, open.pictures.length, lang)} />
          ) : waiting.length === 0 ? (
            <p className="text-sm text-fg-secondary">{t.queueEmpty}</p>
          ) : (
            <PictureList
              rows={waiting}
              onShow={(row) => void showRow(row)}
              shownId={shownId}
              nextId={goesOn ? (next?.id ?? null) : null}
              actions={actions}
              t={t}
              menu={(row, index) => [
                { id: 'up', label: t.up, icon: 'arrow-up', disabled: index === 0, onSelect: () => void actions.move(row, -1) },
                { id: 'down', label: t.down, icon: 'arrow-down', disabled: index === waiting.length - 1, onSelect: () => void actions.move(row, 1) },
                { id: 'unqueue', label: t.unqueue, icon: 'close', onSelect: () => void actions.unqueue(row) },
              ]}
            />
          )}
        </div>
        <div className="flex flex-wrap gap-x-4">
          {!open && at > 0 && (
            <Button variant="ghost" size="sm" icon="rotate-ccw" disabled={busy} onClick={() => leaf(waiting[0])}>
              {t.fromStart}
            </Button>
          )}
          <a className="realm-btn realm-btn--ghost realm-btn--sm" href={picturesHref}>
            <Icon name="plus" />
            {t.morePictures}
          </a>
        </div>
      </section>
      {picking && <PresentDialog lang={lang} table={table} papers={papers} maps={maps} areas={areas} actions={actions} picturesHref={picturesHref} onShow={(row, at) => void showRow(row, at)} onClose={() => setPicking(false)} />}
      {asked && <AskShow row={asked} chosen={asking?.version} lang={lang} busy={busy} onClose={() => setAsking(null)} onShow={(version) => void agree(version)} />}
    </div>
  );
}
