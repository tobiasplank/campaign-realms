/**
 * "On the table" (plan 07b, step 1): what the DM shows, the same for
 * everyone. DM roles have the queue or an album beside it, everyone the full
 * screen and what was shown today (redesign, stage 8: on phones below the table).
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import EmptyArt from '../base/EmptyArt';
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
import { nextInQueue, shownToday } from '../../lib/presentation/stage';
import type { Opened, OpenPicture } from '../../lib/presentation/store';
import { SHOW_PICTURE_EVENT } from '../../lib/ui/campaignEvents';
import { counted } from '../../lib/ui/counted';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import HeaderPart from '../campaign/workspace/HeaderPart';
import { useWide } from '../maps/useWide';
import AlbumBeside from './AlbumBeside';
import { albumBesideTable, keepOpened } from './openedAlbum';
import PictureList from './PictureList';
import ShownToday from './ShownToday';
import StageView from './StageView';
import { FullTable } from './TableScreen';
import { useActions } from './useActions';
import { useTable, type LoadedTable } from './useTable';
import { useViewers } from './useViewers';
import '../../styles/table.css';

const TodayDialog = later(() => import('./TodayDialog'));

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  /** The second screen: this page without controls */
  screenHref: string;
  picturesHref: string;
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
  const [today, setToday] = useState<{ id?: string } | null>(null);
  const wide = useWide();

  const stage = table?.stage ?? null;
  const shown = stage?.shown ?? null;
  const earlier = useMemo(() => (stage && table ? shownToday(stage, table.session, new Date()) : []), [stage, table]);
  const line = !stage ? null : isDm ? viewersLine(names, t, lang) : shown ? t.line.shown : t.line.nothing;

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

  const openToday = (id?: string) => setToday({ id });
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
      {wide && earlier.length > 0 && (
        <Button variant="ghost" icon="history" onClick={() => openToday()}>
          {formatMessage(t.todayCount, { count: earlier.length })}
        </Button>
      )}
    </>
  );
  const showPicture = () => window.dispatchEvent(new CustomEvent(SHOW_PICTURE_EVENT));
  const view = shown ? (
    <StageView piece={shown} t={t} />
  ) : (
    <EmptyArt size="stage" art="empty-world" title={isDm ? t.empty.dmTitle : t.empty.playerTitle}>
      {isDm ? t.empty.dmText : t.empty.playerText}
    </EmptyArt>
  );
  const before = !wide && <ShownToday pieces={earlier} onOpen={openToday} t={t} />;

  return (
    <>
      {line && <HeaderPart place="line">{line}</HeaderPart>}
      {wide && <HeaderPart place="actions">{tools}</HeaderPart>}
      <p className="sr-only" aria-live="polite">
        {shown ? (shown.line ? formatMessage(t.pictureAltLine, { line: shown.line }) : t.pictureAlt) : t.line.nothing}
      </p>
      {isDm ? (
        <DmTable context={context} table={table} reload={reload} t={t} lang={lang} picturesHref={props.picturesHref} tools={!wide && tools} today={before} onShowPicture={showPicture}>
          {view}
        </DmTable>
      ) : (
        <div className="space-y-6">
          {view}
          {!wide && shown && <div className="realm-table-tools">{tools}</div>}
          {before}
        </div>
      )}
      {full && <FullTable piece={shown} lang={lang} onClose={() => setFull(false)} />}
      {today && <TodayDialog pieces={earlier} first={today.id} lang={lang} onClose={() => setToday(null)} dm={isDm ? { context, shownId: shown?.id ?? null, reload } : null} />}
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
  /** Screens, on phones; wide windows have them in the head of the page */
  tools: React.ReactNode;
  today: React.ReactNode;
  onShowPicture: () => void;
  children: React.ReactNode;
}

const TABS = 'table-beside';

function DmTable({ context, table, reload, t, lang, picturesHref, tools, today, onShowPicture, children }: DmProps) {
  const { pictures, queue } = table;
  const actions = useActions(context, pictures, t, reload);
  const byId = useMemo(() => new Map(pictures.map((picture) => [picture.id, picture])), [pictures]);
  const waiting = queue.items.map((id) => byId.get(id)).filter((picture): picture is OpenPicture => picture !== undefined);
  const shownId = table.stage?.shown?.id ?? null;
  const at = waiting.findIndex(({ id }) => id === shownId);
  const busy = actions.busy !== null;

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
  const leaf = (picture: OpenPicture | undefined) => {
    if (picture && !busy) void actions.show(picture);
  };

  const next = byId.get((around ? around.next : nextInQueue(queue, shownId, (id) => byId.has(id))) ?? '');
  const previous = around ? byId.get(around.previous ?? '') : at > 0 ? waiting[at - 1] : undefined;
  const name = next && titleOf(next.payload);
  const nextLabel = around ? (started ? t.album.next : t.album.first) : name ? formatMessage(t.showNext, { line: name }) : t.next;
  return (
    <div className="realm-table-desk">
      <div className="realm-table-desk__stage">
        {children}
        <div className="realm-table-tools">
          {shownId && (
            <Button variant="ghost" icon="eye-off" busy={actions.busy === 'table'} disabled={busy} onClick={() => void actions.clear()}>
              {t.clear}
            </Button>
          )}
          {/* Leafing buttons are never disabled: they would lose the focus, and it goes on with the same key */}
          {(previous || (around && started)) && (
            <Button variant="ghost" icon="arrow-left" aria-disabled={!previous || undefined} onClick={() => leaf(previous)}>
              {t.album.previous}
            </Button>
          )}
          {(next || around) && (
            <span className="realm-table-next">
              <Button variant="primary" aria-disabled={!next || undefined} onClick={() => leaf(next)}>
                <span className="line-clamp-1 wrap-anywhere">{nextLabel}</span>
              </Button>
            </span>
          )}
          <Button variant={next || around ? 'ghost' : 'primary'} icon={next || around ? 'image' : undefined} onClick={onShowPicture}>
            {t.dialog.title}
          </Button>
        </div>
        {tools && <div className="realm-table-tools">{tools}</div>}
      </div>
      <section aria-labelledby={albums.length > 0 ? undefined : 'table-queue'} aria-label={albums.length > 0 ? t.album.beside : undefined} className="realm-table-desk__queue">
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
        <div {...(albums.length > 0 ? tabPanelProps(TABS, open ? 'album' : 'queue', true) : {})} className="space-y-3">
          {open ? (
            <AlbumBeside albums={albums} open={open} onOpen={openAlbum} queue={queue} shownId={shownId} nextId={next?.id ?? null} actions={actions} t={t} count={counted(t.gallery.count, open.pictures.length, lang)} />
          ) : waiting.length === 0 ? (
            <p className="text-sm text-fg-secondary">{t.queueEmpty}</p>
          ) : (
            <PictureList
              pictures={waiting}
              shownId={shownId}
              nextId={next?.id ?? null}
              actions={actions}
              t={t}
              menu={(picture, index) => [
                { id: 'up', label: t.up, icon: 'arrow-up', disabled: index === 0, onSelect: () => void actions.move(picture, -1) },
                { id: 'down', label: t.down, icon: 'arrow-down', disabled: index === waiting.length - 1, onSelect: () => void actions.move(picture, 1) },
                { id: 'unqueue', label: t.unqueue, icon: 'close', onSelect: () => void actions.unqueue(picture) },
              ]}
            />
          )}
        </div>
        <div className="flex flex-wrap gap-x-4">
          {!open && at > 0 && (
            <Button variant="ghost" size="sm" icon="rotate-ccw" disabled={busy} onClick={() => void actions.show(waiting[0])}>
              {t.fromStart}
            </Button>
          )}
          <a className="realm-btn realm-btn--ghost realm-btn--sm" href={picturesHref}>
            <Icon name="plus" />
            {t.morePictures}
          </a>
        </div>
      </section>
      {today}
    </div>
  );
}
