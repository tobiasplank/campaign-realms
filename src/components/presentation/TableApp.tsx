/**
 * "On the table" (plan 07b, step 1): what the DM shows, the same for
 * everyone. DM roles have the queue beside it, everyone the full screen and
 * what was shown today.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import EmptyArt from '../base/EmptyArt';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/identity';
import '../../i18n/parts/presentation';
import type { Identity } from '../../lib/crypto/identity';
import { nextInQueue, shownToday } from '../../lib/presentation/stage';
import type { Opened, OpenPicture } from '../../lib/presentation/store';
import { SHOW_PICTURE_EVENT } from '../../lib/ui/campaignEvents';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import HeaderPart from '../campaign/workspace/HeaderPart';
import QueueList from './QueueList';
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

  const tools = (earlier.length > 0 || shown) && (
    <div className="realm-table-tools">
      {earlier.length > 0 && (
        <Button variant="ghost" size="sm" icon="history" onClick={() => setToday(true)}>
          {formatMessage(t.todayCount, { count: earlier.length })}
        </Button>
      )}
      {shown && (
        <Button variant="secondary" size="sm" icon="maximize" onClick={() => setFull(true)}>
          {t.fullscreen}
        </Button>
      )}
    </div>
  );
  const view = shown ? (
    <StageView piece={shown} t={t} />
  ) : (
    <EmptyArt
      size="stage"
      art="empty-world"
      title={isDm ? t.empty.dmTitle : t.empty.playerTitle}
      action={
        isDm && (
          <Button variant="primary" icon="image" onClick={() => window.dispatchEvent(new CustomEvent(SHOW_PICTURE_EVENT))}>
            {t.dialog.title}
          </Button>
        )
      }
    >
      {isDm ? t.empty.dmText : t.empty.playerText}
    </EmptyArt>
  );

  return (
    <>
      {line && <HeaderPart place="line">{line}</HeaderPart>}
      {!isDm && <HeaderPart place="actions">{tools}</HeaderPart>}
      <p className="sr-only" aria-live="polite">
        {shown ? (shown.line ? formatMessage(t.pictureAltLine, { line: shown.line }) : t.pictureAlt) : t.line.nothing}
      </p>
      {isDm ? (
        <DmTable context={context} table={table} reload={reload} t={t} screenHref={props.screenHref} tools={tools}>
          {view}
        </DmTable>
      ) : (
        view
      )}
      {full && <FullTable piece={shown} lang={lang} onClose={() => setFull(false)} />}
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
  screenHref: string;
  tools: React.ReactNode;
  children: React.ReactNode;
}

function DmTable({ context, table, reload, t, screenHref, tools, children }: DmProps) {
  const { pictures, queue } = table;
  const actions = useActions(context, pictures, t, reload);
  const byId = useMemo(() => new Map(pictures.map((picture) => [picture.id, picture])), [pictures]);
  const waiting = queue.items.map((id) => byId.get(id)).filter((picture): picture is OpenPicture => picture !== undefined);
  const shownId = table.stage?.shown?.id ?? null;
  const next = byId.get(nextInQueue(queue, shownId, (id) => byId.has(id)) ?? '');
  return (
    <div className="realm-table-desk">
      <section aria-labelledby="table-queue" className="realm-table-desk__queue">
        <h2 id="table-queue" className="text-xs font-semibold uppercase tracking-wider text-fg-secondary">
          {t.queue}
        </h2>
        <QueueList pictures={waiting} shownId={shownId} actions={actions} t={t} />
      </section>
      <div className="min-w-0 space-y-4">
        {children}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <div className="realm-table-tools">
            {next && (
              <Button variant="secondary" size="sm" icon="arrow-right" busy={actions.busy === next.id} disabled={actions.busy !== null} onClick={() => void actions.show(next)}>
                {t.next}
              </Button>
            )}
            {shownId && (
              <Button variant="secondary" size="sm" icon="eye-off" busy={actions.busy === 'table'} disabled={actions.busy !== null} onClick={() => void actions.clear()}>
                {t.clear}
              </Button>
            )}
          </div>
          <a className="realm-table-tv realm-btn realm-btn--ghost realm-btn--sm" href={screenHref} target="_blank" rel="noopener" title={t.screenHint}>
            <Icon name="monitor" />
            {t.screen}
          </a>
          {tools}
        </div>
      </div>
    </div>
  );
}
