/**
 * One folder of the planning (redesign, plan
 * 20261230_plan_redesign_foundation.md): its entries with a box each to check
 * them off while playing, and below what one can do with the folder itself.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import AiTag from '../campaign/assistant/AiTag';
import { planDayName, type PlanLabels } from './planParts';
import type { Locale } from '../../i18n';
import { progress } from '../../lib/planning/entry';
import type { OpenPlanEntry, OpenPlanFolder } from '../../lib/planning/store';
import { shortDay } from '../../lib/ui/dayDividers';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/campaign.css';
import '../../styles/writing.css';

export interface FolderActions {
  onOpen: (entry: OpenPlanEntry) => void;
  onEdit: (entry: OpenPlanEntry) => void;
  onDelete: (entry: OpenPlanEntry) => void;
  onPlayed: (entry: OpenPlanEntry, played: boolean) => void;
  onMove: (entry: OpenPlanEntry, delta: -1 | 1) => void;
  onEditFolder: () => void;
  onDeleteFolder: () => void;
  /** Starts a session with the folder, or gives it to the running one */
  onUse: () => void;
  onRelease: () => void;
  /** Moves what was not played to the next session; absent while there is none or nothing to move */
  onMoveOpen?: () => void;
}

interface PlanFolderViewProps extends FolderActions {
  t: PlanLabels;
  lang: Locale;
  folder: OpenPlanFolder;
  /** In their order */
  entries: readonly OpenPlanEntry[];
  current: string | null;
  /** The folder of the running session */
  isRunning: boolean;
  sessionRuns: boolean;
  playedAt: readonly string[];
  /** The next session, where open entries go */
  next: OpenPlanFolder | null;
  busy: boolean;
  placeName: (id: string) => string | null;
  encounterHref: (entry: OpenPlanEntry) => string | null;
  journalHref: string | null;
  /** The folder has the page to itself: its title is the page's */
  page: boolean;
  /** Leads back to the folders */
  back: ReactNode;
}

export default function PlanFolderView(props: PlanFolderViewProps) {
  const { t, lang, folder, entries } = props;
  const [ordering, setOrdering] = useState(false);
  const done = entries.filter((entry) => entry.payload.played).length;
  const part = entries.length > 0 ? formatMessage(t.donePart, { done, total: entries.length }) : null;
  const day = folder.payload.plannedDate && !props.isRunning && props.playedAt.length === 0 ? formatMessage(t.plannedFor, { date: planDayName(folder.payload.plannedDate, lang) }) : null;
  const played = props.playedAt.length > 0 && !props.isRunning ? formatMessage(t.playedOn, { dates: new Intl.ListFormat(lang).format(props.playedAt.map((at) => shortDay(at, lang))) }) : null;
  const about = [props.isRunning ? t.running : null, day, played, done > 0 || props.isRunning ? part : null].filter(Boolean).join(', ');

  const detail = (entry: OpenPlanEntry) => {
    const sections = progress(entry.payload);
    const place = entry.payload.placeId ? props.placeName(entry.payload.placeId) : null;
    return [place, sections.done > 0 ? formatMessage(t.progress, sections) : props.encounterHref(entry) ? t.prepared : null].filter(Boolean).join(', ');
  };

  const end = (entry: OpenPlanEntry, index: number) => {
    if (ordering)
      return (
        <span className="flex shrink-0">
          <Button variant="ghost" size="sm" icon="arrow-up" disabled={index === 0} aria-label={`${t.moveUp}: ${entry.payload.title}`} onClick={() => props.onMove(entry, -1)} />
          <Button variant="ghost" size="sm" icon="arrow-down" disabled={index === entries.length - 1} aria-label={`${t.moveDown}: ${entry.payload.title}`} onClick={() => props.onMove(entry, 1)} />
        </span>
      );
    const fight = entry.payload.played ? null : props.encounterHref(entry);
    if (fight)
      return (
        <a className="realm-btn realm-btn--ghost realm-btn--sm shrink-0" href={fight}>
          {t.start}
        </a>
      );
    return (
      <ActionMenu
        label={formatMessage(t.entryMenu, { name: entry.payload.title })}
        items={[
          { id: 'edit', label: t.edit, icon: 'pencil', onSelect: () => props.onEdit(entry) },
          { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: () => props.onDelete(entry) },
        ]}
      />
    );
  };

  const Title = props.page ? 'h1' : 'h2';
  return (
    <>
      <header className={props.page ? 'realm-on-picture space-y-1' : 'space-y-1'}>
        {props.back}
        <Title className={props.page ? 'realm-module-header__title' : 'realm-section-title mb-0'} tabIndex={-1}>
          {folder.payload.title}
        </Title>
        {about && <p className={props.page ? '' : 'text-2xs text-fg-secondary'}>{about}</p>}
      </header>
      {props.isRunning && (
        <Alert
          tone="warning"
          icon="hourglass"
          title={t.runningNow}
          action={
            <Button variant="ghost" size="sm" busy={props.busy} onClick={props.onRelease}>
              {t.unlink}
            </Button>
          }
        >
          {t.runningText}
        </Alert>
      )}
      {entries.length === 0 ? (
        <p className="text-fg-secondary">{t.emptyFolder}</p>
      ) : (
        <div>
          <ol className="realm-surface realm-list-rule realm-picture-rows realm-plan-entries">
            {entries.map((entry, index) => (
              <PictureRow
                key={entry.id}
                id={entry.id}
                lead={<Checkbox hideLabel checked={entry.payload.played} onChange={(value) => props.onPlayed(entry, value)} label={formatMessage(t.playedMark, { name: entry.payload.title })} />}
                name={
                  <span className={entry.payload.played ? 'text-fg-secondary' : undefined}>
                    <span className="realm-plan-kind">{t.types[entry.payload.type]}</span>
                    {entry.payload.title} <AiTag lang={lang} marked={entry.payload.ai} />
                  </span>
                }
                detail={detail(entry)}
                current={entry.id === props.current}
                onOpen={() => props.onOpen(entry)}
                end={end(entry, index)}
              />
            ))}
          </ol>
          <div className="mt-2 flex flex-wrap items-center gap-x-4">
            {entries.length > 1 && (
              <Button variant="ghost" size="sm" icon={ordering ? 'check' : 'list-ordered'} aria-pressed={ordering} onClick={() => setOrdering(!ordering)}>
                {ordering ? t.orderDone : t.order}
              </Button>
            )}
            {props.onMoveOpen && props.next && (
              <Button variant="ghost" size="sm" icon="arrow-right" busy={props.busy} title={formatMessage(t.moveOpenText, { folder: props.next.payload.title })} onClick={props.onMoveOpen}>
                {t.moveOpen}
              </Button>
            )}
          </div>
        </div>
      )}
      <section>
        <h3 className="realm-section-title">{t.thisFolder}</h3>
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {!props.isRunning && (
            <PictureRow
              name={<span className="realm-plan-action">{props.sessionRuns ? t.linkSession : t.startSession}</span>}
              detail={props.sessionRuns ? t.useText : t.startText}
              end={
                <Button variant="ghost" size="sm" className="shrink-0" busy={props.busy} onClick={props.onUse}>
                  {props.sessionRuns ? t.use : t.start}
                </Button>
              }
            />
          )}
          <PictureRow name={<span className="realm-plan-action">{t.editFolder}</span>} detail={t.editFolderText} onOpen={props.onEditFolder} end={<Icon name="chevron-right" className="shrink-0 text-fg-secondary" />} />
          {props.journalHref && props.playedAt.length > 0 && (
            <PictureRow name={<span className="realm-plan-action">{t.openJournal}</span>} href={`${props.journalHref}?tab=sessions`} end={<Icon name="chevron-right" className="shrink-0 text-fg-secondary" />} />
          )}
        </ul>
        <Button variant="danger" size="sm" icon="trash" className="mt-2" onClick={props.onDeleteFolder}>
          {t.deleteFolder}
        </Button>
      </section>
    </>
  );
}
