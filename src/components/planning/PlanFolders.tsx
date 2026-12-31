/**
 * The folders of the planning (redesign, plan
 * 20261230_plan_redesign_foundation.md): sessions still to play, the
 * collections and what was played; while someone searches, the entries found.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import { FolderPicture, entryCount, planDayName, type PlanLabels } from './planParts';
import type { Locale } from '../../i18n';
import type { OpenPlanEntry, OpenPlanFolder } from '../../lib/planning/store';
import { shortDay } from '../../lib/ui/dayDividers';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/campaign.css';
import '../../styles/writing.css';

/** Played folders shown at once; the others wait behind "All" */
const PLAYED_SHOWN = 3;

interface PlanFoldersProps {
  t: PlanLabels;
  lang: Locale;
  folders: readonly OpenPlanFolder[];
  entries: readonly OpenPlanEntry[];
  /** The folder of the running session */
  running: string | null;
  /** When a folder was played, the last time first */
  playedAt: (id: string) => string[];
  /** The folder open beside the list */
  current: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
}

const chevron = <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />;

export default function PlanFolders({ t, lang, folders, entries, running, playedAt, current, onOpen, onNew }: PlanFoldersProps) {
  const [all, setAll] = useState(false);
  const inside = (id: string) => entries.filter((entry) => entry.payload.folderId === id);
  const isPlayed = (folder: OpenPlanFolder) => folder.id !== running && playedAt(folder.id).length > 0;
  const open = folders.filter((folder) => !isPlayed(folder));
  // What is being played stands first
  const sessions = open.filter((folder) => folder.id === running || folder.payload.plannedDate !== null).sort((a, b) => Number(b.id === running) - Number(a.id === running));
  const collections = open.filter((folder) => !sessions.includes(folder));
  const played = folders.filter(isPlayed);

  const detail = (folder: OpenPlanFolder) => {
    const own = inside(folder.id);
    if (folder.id === running)
      return (
        <>
          <b className="font-semibold text-gold">{t.running}</b>
          {own.length > 0 && <span className="block">{formatMessage(t.donePart, { done: own.filter((entry) => entry.payload.played).length, total: own.length })}</span>}
        </>
      );
    return (
      <>
        {folder.payload.plannedDate && <span className="block">{formatMessage(t.plannedFor, { date: planDayName(folder.payload.plannedDate, lang) })}</span>}
        {entryCount(own.length, t)}
      </>
    );
  };
  const row = (folder: OpenPlanFolder) => (
    <PictureRow
      key={folder.id}
      id={folder.id}
      picture={<FolderPicture folder={folder.payload} running={folder.id === running} />}
      name={folder.payload.title}
      detail={isPlayed(folder) ? shortDay(playedAt(folder.id)[0], lang) : detail(folder)}
      current={folder.id === current}
      onOpen={() => onOpen(folder.id)}
      end={chevron}
    />
  );
  const rows = (list: readonly OpenPlanFolder[]) => <ul className="realm-surface realm-list-rule realm-picture-rows">{list.map(row)}</ul>;

  return (
    <>
      <section>
        <h2 className="realm-section-title items-center">
          {t.sessions}
          <Button variant="ghost" size="sm" icon="plus" aria-label={t.newFolder} onClick={onNew}>
            {t.addFolder}
          </Button>
        </h2>
        {sessions.length > 0 ? rows(sessions) : <p className="text-fg-secondary">{t.noSessions}</p>}
      </section>
      {collections.length > 0 && (
        <section>
          <h2 className="realm-section-title">{t.collections}</h2>
          {rows(collections)}
        </section>
      )}
      {played.length > 0 && (
        <section>
          <h2 className="realm-section-title items-center">
            {t.playedTitle}
            {played.length > PLAYED_SHOWN && !all && (
              <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
                {t.showAll}
              </Button>
            )}
          </h2>
          {rows(all ? played : played.slice(0, PLAYED_SHOWN))}
        </section>
      )}
    </>
  );
}

/** Entries that fit the search, with the folder they lie in */
export function PlanFound({ t, found, folders, onOpen }: { t: PlanLabels; found: readonly OpenPlanEntry[]; folders: readonly OpenPlanFolder[]; onOpen: (entry: OpenPlanEntry) => void }) {
  return (
    <>
      <p role="status" className={found.length > 0 ? 'text-2xs text-fg-secondary' : 'text-fg-secondary'}>
        {found.length > 0 ? entryCount(found.length, t) : t.nothingFound}
      </p>
      {found.length > 0 && (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {found.map((entry) => (
            <PictureRow
              key={entry.id}
              name={entry.payload.title}
              detail={[t.types[entry.payload.type], folders.find((folder) => folder.id === entry.payload.folderId)?.payload.title].filter(Boolean).join(', ')}
              onOpen={() => onOpen(entry)}
              end={chevron}
            />
          ))}
        </ul>
      )}
    </>
  );
}
