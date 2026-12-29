/**
 * Planning module (phase P): DM roles prepare sessions in folders with
 * entries (scenes, encounters, NPC appearances, places, puzzles, notes)
 * whose sections link to each other. A folder can be played as a session;
 * during play sections are checked off, afterwards open entries move to the
 * next folder. Everything is 'gm' content, decrypted in the browser; co-DMs
 * share the folders.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import ConfirmButton from '../base/ConfirmButton';
import Icon, { type IconName } from '../base/Icon';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import AiTag, { AiRemoveButton } from '../campaign/assistant/AiTag';
import TextField from '../base/TextField';
import IdentityGate from '../identity/IdentityGate';
import WorldPicker, { WorldLink } from '../world/WorldPicker';
import { useWorldGraph } from '../world/useWorldGraph';
import PlanDocView from './PlanDocView';
import type { LiveEditor } from '../../lib/realtime/live';
import { saveLive, SeenTexts, type LiveSession } from '../../lib/planning/liveSave';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/identity';
import '../../i18n/parts/planning';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { loadPreparedEncounters } from '../../lib/encounters/sources';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import { emptyPlanDoc, planDocText, planHeadings, sectionAnchor, type PlanDoc } from '../../lib/planning/doc';
import {
  PLAN_ENTRY_TYPES,
  PLAN_LIMITS,
  backlinks,
  endSort,
  isPlanDate,
  moveSort,
  nextFolder,
  openEntries,
  progress,
  sortBetween,
  sortEntries,
  sortFolders,
  type PlanEntryPayload,
  type PlanEntryType,
  type PlanFolderPayload,
} from '../../lib/planning/entry';
import { deletePlanItem, loadPlanning, savePlanEntry, savePlanFolder, withoutItem, withSavedEntry, withSavedFolder, type OpenPlanEntry, type OpenPlanFolder, type PlanningLoad } from '../../lib/planning/store';
import { scrollBehavior } from '../../lib/ui/motion';
import { fetchSessionFolders, postSessionAction, type LinkedSession } from '../../lib/campaign/sessionsClient';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import '../../styles/writing.css';

// Loaded when they are shown (fix plan S8)
const PlanTextEditor = later(() => import('./PlanTextEditor'), { spinner: true });
const LivePlanText = later(() => import('./LivePlanText'), { spinner: true });

interface PlanningAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Encounters page when the module is on: prepared encounters start there */
  encountersHref: string | null;
  codexHref: string | null;
  journalHref: string | null;
  /** DM roles of the campaign, for the avatars of live co-editing */
  editors: LiveEditor[];
}

type Dictionary = TranslationDictionary;
type Labels = Dictionary['planning'];

interface SessionState {
  running: { id: string; planFolderId?: string | null } | null;
  linked: LinkedSession[];
}

export const ENTRY_ICONS: Record<PlanEntryType, IconName> = {
  scene: 'castle',
  encounter: 'swords',
  npc: 'user',
  place: 'map-pin',
  puzzle: 'brain',
  note: 'notebook',
};

const LIVE_TABLES = ['campaign_content', 'campaign_sessions'] as const;

export default function PlanningApp(props: PlanningAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Planning {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}


function Planning(props: PlanningAppProps & { identity: Identity; dictionary: Dictionary }) {
  const { dictionary, identity } = props;
  const t = dictionary.planning;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [load, setLoad] = useState<PlanningLoad | null>(null);
  const [sessions, setSessions] = useState<SessionState>({ running: null, linked: [] });
  const [encounters, setEncounters] = useState<{ id: string; name: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const [folderId, setFolderId] = useState<string | null>(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('folder')));
  const [folderForm, setFolderForm] = useState<{ folder: OpenPlanFolder | null } | null>(null);
  const [editing, setEditing] = useState<{ entry: OpenPlanEntry | null } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const world = useWorldGraph(props.campaignId, keys, identity, props.lang);
  const loadRef = useRef(load);
  loadRef.current = load;
  /** Stored texts of the open entry, version by version */
  const editedId = editing?.entry?.id ?? null;
  const seenTexts = useMemo(() => {
    const texts = new SeenTexts();
    if (editedId && editing?.entry) texts.note(editing.entry);
    return texts;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new list only for another entry
  }, [editedId]);
  useEffect(() => {
    const stored = load?.entries.find((entry) => entry.id === editedId);
    if (stored) seenTexts.note(stored);
  }, [load, editedId, seenTexts]);

  const reload = useCallback(async () => {
    try {
      const campaignKeys = await ensureCampaignKeys(props.campaignId, identity);
      const [planning, sessionState, prepared] = await Promise.all([
        loadPlanning(props.campaignId, campaignKeys, identity),
        fetchSessionFolders(props.campaignId),
        props.encountersHref ? loadPreparedEncounters(props.campaignId, campaignKeys, identity).catch(() => []) : Promise.resolve([]),
      ]);
      setKeys(campaignKeys);
      setLoad(planning);
      setSessions(sessionState);
      setEncounters(prepared.map((item) => ({ id: item.id, name: item.payload.name })));
      setFailed(false);
      return planning;
    } catch (err) {
      console.error('[planning] Loading the planning failed:', err);
      setFailed(true);
      return null;
    }
  }, [props.campaignId, props.encountersHref, identity]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(props.campaignId, LIVE_TABLES, () => void reload(), { throttleMs: 1000 });

  const folders = useMemo(() => sortFolders(load?.folders ?? []), [load]);
  const allEntries = useMemo(() => load?.entries ?? [], [load]);
  const links = useMemo(() => backlinks(allEntries), [allEntries]);
  // Without a choice: the plan being played, else the newest
  const folder = folders.find((item) => item.id === folderId) ?? folders.find((item) => item.id === sessions.running?.planFolderId) ?? folders[0] ?? null;
  const entries = useMemo(() => (folder ? sortEntries(allEntries.filter((entry) => entry.payload.folderId === folder.id)) : []), [allEntries, folder]);
  const searchHits = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    return allEntries.filter((entry) => `${entry.payload.title} ${planDocText(entry.payload.doc)}`.toLowerCase().includes(needle));
  }, [allEntries, query]);

  // The chosen folder stays in the address, so a reload or a shared link opens it again
  const shownFolder = folder?.id ?? null;
  useEffect(() => {
    if (!shownFolder) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('folder') === shownFolder) return;
    url.searchParams.set('folder', shownFolder);
    window.history.replaceState(window.history.state, '', url);
  }, [shownFolder]);

  // Jump to a section once its entry is on screen
  useEffect(() => {
    if (!pendingJump) return;
    const element = document.getElementById(pendingJump);
    if (!element) return;
    element.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    element.classList.add('realm-plan-section--target');
    window.setTimeout(() => element.classList.remove('realm-plan-section--target'), 2000);
    setPendingJump(null);
  }, [pendingJump, entries, collapsed]);

  const navigate = (entryId: string, headingId: string | null) => {
    const target = allEntries.find((entry) => entry.id === entryId);
    if (!target) return;
    setQuery('');
    setFolderId(target.payload.folderId);
    setCollapsed((set) => {
      const next = new Set(set);
      next.delete(entryId);
      return next;
    });
    setPendingJump(headingId ? sectionAnchor(entryId, headingId) : `plan-${entryId.slice(-12)}`);
  };

  const targetTitle = (entryId: string, headingId: string | null) => {
    const target = allEntries.find((entry) => entry.id === entryId);
    if (!target) return null;
    if (!headingId) return target.payload.title;
    const heading = planHeadings(target.payload.doc).find((item) => item.id === headingId);
    return heading ? `${target.payload.title}: ${heading.text}` : null;
  };

  /** Applies a small change (check, order, folder) to the newest version; retries once after a conflict */
  const updateEntry = async (id: string, change: (payload: PlanEntryPayload) => PlanEntryPayload) => {
    if (!keys) return;
    const attempt = async (source: PlanningLoad | null) => {
      const current = source?.entries.find((entry) => entry.id === id);
      if (!current) return;
      const saved = await savePlanEntry(props.campaignId, change(current.payload), current, keys, identity);
      setLoad((state) => (state ? { ...state, entries: state.entries.map((entry) => (entry.id === id ? saved : entry)) } : state));
    };
    try {
      await attempt(loadRef.current);
    } catch (err) {
      if (err instanceof ContentRequestError && err.status === 409) {
        try {
          await attempt(await reload());
          return;
        } catch (retryErr) {
          console.error('[planning] Saving an entry failed:', retryErr);
        }
      } else console.error('[planning] Saving an entry failed:', err);
      showToast(t.saveFailed, 'danger');
    }
  };

  /** Deletes a folder or an entry; it is gone from the page also when the next load fails */
  const removeItem = async (id: string) => {
    await deletePlanItem(props.campaignId, id);
    setLoad((state) => state && withoutItem(state, id));
  };

  const moveOpen = async () => {
    if (!folder || !keys) return;
    const next = nextFolder(folders, folder.id);
    if (!next) return;
    setBusy(true);
    let sort = endSort(allEntries.filter((entry) => entry.payload.folderId === next.id));
    let moved = 0;
    try {
      for (const entry of openEntries(allEntries, folder.id)) {
        const target = sort++;
        await updateEntry(entry.id, (payload) => ({ ...payload, folderId: next.id, sort: target }));
        moved++;
      }
      showToast(formatMessage(t.moved, { count: moved, folder: next.payload.title }), 'success');
      setFolderId(next.id);
    } finally {
      setBusy(false);
    }
  };

  const sessionAction = async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    try {
      await postSessionAction(props.campaignId, body);
      setSessions(await fetchSessionFolders(props.campaignId));
      showToast(message, 'success');
    } catch (err) {
      showFailure(err, t.sessionFailed);
    } finally {
      setBusy(false);
    }
  };

  // A reload that fails keeps what is open: the form would lose its text
  if (failed && !load) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!load || !keys) return <p className="text-sm text-fg-muted">{t.loading}</p>;

  const dayFormat = new Intl.DateTimeFormat(props.lang, { dateStyle: 'medium', timeZone: 'UTC' });
  const folderDate = (value: string) => dayFormat.format(new Date(`${value}T00:00:00Z`));
  const runningFolder = sessions.running?.planFolderId ?? null;
  const playedIn = (id: string) => sessions.linked.filter((session) => session.planFolderId === id && session.endedAt);
  const dated = folders.filter((item) => item.payload.plannedDate !== null);
  const collections = folders.filter((item) => item.payload.plannedDate === null);
  const next = folder ? nextFolder(folders, folder.id) : null;
  const open = folder ? openEntries(allEntries, folder.id) : [];

  const folderButton = (item: OpenPlanFolder) => {
    const count = allEntries.filter((entry) => entry.payload.folderId === item.id).length;
    return (
      <li key={item.id}>
        <button
          type="button"
          className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-hover ${folder?.id === item.id ? 'bg-surface-hover text-accent' : 'text-fg'}`}
          aria-current={folder?.id === item.id ? 'true' : undefined}
          onClick={() => {
            setFolderId(item.id);
            setEditing(null);
            setFolderForm(null);
            setQuery('');
          }}
        >
          <Icon name={runningFolder === item.id ? 'circle-play' : item.payload.plannedDate ? 'calendar' : 'files'} className={runningFolder === item.id ? 'text-accent' : 'text-fg-muted'} />
          <span className="min-w-0 flex-1">
            <span className="block break-words">{item.payload.title}</span>
            {item.payload.plannedDate && <span className="block text-2xs text-fg-muted">{folderDate(item.payload.plannedDate)}</span>}
          </span>
          <span className="text-2xs text-fg-faint">{count}</span>
        </button>
      </li>
    );
  };

  // Without a folder the whole page is one stage; its button opens the folder form
  if (!folder && !folderForm) {
    return (
      <>
        {load.unreadable > 0 && <p className="text-2xs text-warning">{formatMessage(t.unreadable, { count: load.unreadable })}</p>}
        <KeyEmpty needs="dm"
          rows={['plan_folder', 'plan_entry']}
          size="stage"
          art="empty-planning"
          title={t.emptyPage.title}
          action={(first) => (
            <Button variant="primary" icon="plus" onClick={() => setFolderForm({ folder: null })}>
              {first ? t.emptyPage.action : t.newFolder}
            </Button>
          )}
        >
          {t.emptyPage.text}
        </KeyEmpty>
      </>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <aside className="space-y-4 rounded-xl border border-line realm-surface p-4" aria-label={t.foldersLabel}>
        <Button size="sm" variant="primary" icon="plus" fullWidth onClick={() => setFolderForm({ folder: null })}>
          {t.newFolder}
        </Button>
        <SearchField label={t.search} value={query} onChange={setQuery} placeholder={t.search} clearLabel={t.clearSearch} hideLabel />
        <div className="space-y-1">
          <h2 className="px-2 text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.sessions}</h2>
          {dated.length === 0 ? <p className="px-2 text-xs text-fg-muted">{t.noSessions}</p> : <ul>{dated.map(folderButton)}</ul>}
        </div>
        <div className="space-y-1">
          <h2 className="px-2 text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.collections}</h2>
          {collections.length === 0 ? <p className="px-2 text-xs text-fg-muted">{t.noCollections}</p> : <ul>{collections.map(folderButton)}</ul>}
        </div>
        {load.unreadable > 0 && <p className="px-2 text-2xs text-warning">{formatMessage(t.unreadable, { count: load.unreadable })}</p>}
      </aside>

      <section className="min-w-0 space-y-4">
        {folderForm ? (
          <FolderForm
            folder={folderForm.folder}
            labels={t}
            folders={folders}
            onCancel={() => setFolderForm(null)}
            onSave={async (payload) => {
              const saved = await savePlanFolder(props.campaignId, payload, folderForm.folder, keys, identity);
              setLoad((state) => state && withSavedFolder(state, saved));
              await reload();
              setFolderForm(null);
              setFolderId(saved.id);
              showToast(t.folderSaved, 'success');
            }}
          />
        ) : searchHits ? (
          <div className="space-y-2 rounded-xl border border-line realm-surface p-5">
            <h2 className="font-serif text-lg font-semibold text-heading">{formatMessage(t.searchHits, { count: searchHits.length })}</h2>
            <ul className="space-y-1">
              {searchHits.map((entry) => (
                <li key={entry.id}>
                  <button type="button" className="realm-details-link inline-flex items-center gap-2 text-sm" onClick={() => navigate(entry.id, null)}>
                    <Icon name={ENTRY_ICONS[entry.payload.type]} />
                    {entry.payload.title}
                    <span className="text-2xs text-fg-muted">{folders.find((item) => item.id === entry.payload.folderId)?.payload.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : !folder ? null : (
          <>
            <header className="space-y-3 rounded-xl border border-line realm-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-serif text-xl font-bold text-heading">{folder.payload.title}</h2>
                    {runningFolder === folder.id && <Tag variant="primary">{t.runningTag}</Tag>}
                  </div>
                  <p className="text-xs text-fg-secondary">
                    {folder.payload.plannedDate ? formatMessage(t.plannedFor, { date: folderDate(folder.payload.plannedDate) }) : t.collectionHint}
                    {playedIn(folder.id).length > 0 && ` · ${formatMessage(t.playedOn, { dates: playedIn(folder.id).map((session) => new Intl.DateTimeFormat(props.lang, { dateStyle: 'medium' }).format(new Date(session.startedAt))).join(', ') })}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" icon="pencil" onClick={() => setFolderForm({ folder })}>
                    {t.editFolder}
                  </Button>
                  <ConfirmButton
                    size="sm"
                    variant="ghost"
                    icon="trash"
                    confirmLabel={entries.length > 0 ? formatMessage(t.deleteFolderConfirm, { count: entries.length }) : t.deleteConfirm}
                    onConfirm={async () => {
                      try {
                        for (const entry of entries) await removeItem(entry.id);
                        await removeItem(folder.id);
                        setFolderId(null);
                        await reload();
                        showToast(t.folderDeleted, 'success');
                      } catch (err) {
                        console.error('[planning] Deleting a folder failed:', err);
                        showToast(t.deleteFailed, 'danger');
                        await reload();
                      }
                    }}
                  >
                    {t.deleteFolder}
                  </ConfirmButton>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-line-subtle pt-3">
                {!sessions.running && (
                  <Button size="sm" variant="secondary" icon="circle-play" busy={busy} onClick={() => void sessionAction({ action: 'start', planFolderId: folder.id }, t.sessionStarted)}>
                    {t.startSession}
                  </Button>
                )}
                {sessions.running && runningFolder !== folder.id && (
                  <Button size="sm" variant="secondary" icon="link" busy={busy} onClick={() => void sessionAction({ action: 'folder', planFolderId: folder.id }, t.sessionLinked)}>
                    {t.linkSession}
                  </Button>
                )}
                {sessions.running && runningFolder === folder.id && (
                  <Button size="sm" variant="ghost" icon="link-off" busy={busy} onClick={() => void sessionAction({ action: 'folder', planFolderId: null }, t.sessionUnlinked)}>
                    {t.unlinkSession}
                  </Button>
                )}
                {next && open.length > 0 && (
                  <ConfirmButton size="sm" variant="ghost" icon="arrow-right" busy={busy} confirmLabel={formatMessage(t.moveOpenConfirm, { count: open.length })} onConfirm={moveOpen}>
                    {formatMessage(t.moveOpen, { folder: next.payload.title })}
                  </ConfirmButton>
                )}
                {props.journalHref && playedIn(folder.id).length > 0 && (
                  <a className="realm-details-link inline-flex items-center gap-1 text-sm" href={`${props.journalHref}?tab=sessions`}>
                    <Icon name="notebook" />
                    {t.openJournal}
                  </a>
                )}
              </div>
            </header>

            {editing ? (
              <EntryForm
                key={editing.entry?.id ?? 'new'}
                entry={editing.entry}
                folderId={folder.id}
                folders={folders}
                entries={allEntries}
                encounters={encounters}
                dictionary={dictionary}
                world={world}
                create={{ campaignId: props.campaignId, keys, identity }}
                userId={props.userId}
                editors={props.editors}
                onCancel={() => setEditing(null)}
                onSave={async (payload, id, live) => {
                  const entry = editing.entry;
                  const saved =
                    entry && live
                      ? await saveLive({
                          payload,
                          entry,
                          live,
                          seen: seenTexts,
                          save: (next, previous) => savePlanEntry(props.campaignId, next, previous, keys, identity, id),
                          fresh: async () => (await reload())?.entries.find((item) => item.id === id),
                          isConflict: (err) => err instanceof ContentRequestError && err.status === 409,
                        })
                      : await savePlanEntry(props.campaignId, payload, entry, keys, identity, id);
                  // Also when the reload fails: the entry opened again must not show the text from before
                  setLoad((state) => state && withSavedEntry(state, saved));
                  await live?.saved(saved.handle.revision);
                  await reload();
                  setEditing(null);
                  setFolderId(saved.payload.folderId);
                  setPendingJump(`plan-${saved.id.slice(-12)}`);
                  showToast(t.saved, 'success');
                }}
              />
            ) : (
              <Button variant="primary" icon="plus" onClick={() => setEditing({ entry: null })}>
                {t.newEntry}
              </Button>
            )}

            {entries.length === 0 && !editing && <p className="text-sm text-fg-muted">{t.emptyFolder}</p>}
            <ol className="space-y-3">
              {entries.map((entry, index) => {
                if (editing?.entry?.id === entry.id) return null;
                const state = progress(entry.payload);
                const isCollapsed = collapsed.has(entry.id);
                const encounter = entry.payload.encounterId ? encounters.find((item) => item.id === entry.payload.encounterId) : null;
                return (
                  <li key={entry.id} id={`plan-${entry.id.slice(-12)}`} className={`scroll-mt-24 rounded-xl border bg-surface p-5 ${entry.payload.played ? 'border-line-subtle' : 'border-line'}`}>
                    {/* The title has the whole width and wraps; what one can do stands below it (FB-21) */}
                    <div className="space-y-2">
                      <button
                        type="button"
                        className="flex w-full min-w-0 items-start gap-2 text-left"
                        aria-expanded={!isCollapsed}
                        onClick={() =>
                          setCollapsed((set) => {
                            const nextSet = new Set(set);
                            if (nextSet.has(entry.id)) nextSet.delete(entry.id);
                            else nextSet.add(entry.id);
                            return nextSet;
                          })
                        }
                      >
                        <Icon name={isCollapsed ? 'chevron-right' : 'chevron-down'} className="mt-1 shrink-0 text-fg-muted" />
                        <Icon name={ENTRY_ICONS[entry.payload.type]} className="mt-1 shrink-0 text-gold" />
                        <span className={`min-w-0 break-words font-serif text-lg font-semibold ${entry.payload.played ? 'text-fg-muted' : 'text-heading'}`}>{entry.payload.title}</span>
                      </button>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="mr-auto flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
                          {t.types[entry.payload.type]}
                          <AiTag lang={props.lang} marked={entry.payload.ai} />
                          {state.total > 0 && <span>{formatMessage(t.progress, { done: state.done, total: state.total })}</span>}
                        </span>
                        <AiRemoveButton
                          lang={props.lang}
                          marked={entry.payload.ai}
                          onRemove={async () => {
                            const current = loadRef.current?.entries.find((item) => item.id === entry.id);
                            if (!current || !keys) return;
                            const saved = await savePlanEntry(props.campaignId, { ...current.payload, ai: false }, current, keys, identity);
                            setLoad((state) => state && withSavedEntry(state, saved));
                            await reload();
                          }}
                        />
                        <div className="flex items-center gap-1">
                          <Checkbox checked={entry.payload.played} onChange={(played) => void updateEntry(entry.id, (payload) => ({ ...payload, played }))} label={t.played} />
                          <Button size="sm" variant="ghost" icon="arrow-up" disabled={index === 0} aria-label={t.moveUp} onClick={() => {
                            const sort = moveSort(entries, entry.id, -1);
                            if (sort !== null) void updateEntry(entry.id, (payload) => ({ ...payload, sort }));
                          }} />
                          <Button size="sm" variant="ghost" icon="arrow-down" disabled={index === entries.length - 1} aria-label={t.moveDown} onClick={() => {
                            const sort = moveSort(entries, entry.id, 1);
                            if (sort !== null) void updateEntry(entry.id, (payload) => ({ ...payload, sort }));
                          }} />
                          <Button size="sm" variant="ghost" icon="pencil" aria-label={formatMessage(t.editNamed, { name: entry.payload.title })} onClick={() => setEditing({ entry })} />
                          <ConfirmButton
                            size="sm"
                            variant="ghost"
                            icon="trash"
                            confirmLabel={t.deleteConfirm}
                            ariaLabel={formatMessage(t.deleteNamed, { name: entry.payload.title })}
                            onConfirm={async () => {
                              try {
                                await removeItem(entry.id);
                                await reload();
                              } catch (err) {
                                console.error('[planning] Deleting an entry failed:', err);
                                showToast(t.deleteFailed, 'danger');
                              }
                            }}
                          >
                            {t.delete}
                          </ConfirmButton>
                        </div>
                      </div>
                    </div>
                    {!isCollapsed && (
                      <div className="mt-3 space-y-3">
                        {(encounter || entry.payload.placeId) && (
                          <div className="flex flex-wrap items-center gap-3 text-sm">
                            {entry.payload.placeId && <WorldLink graph={world.graph} id={entry.payload.placeId} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} />}
                            {encounter && props.encountersHref && (
                              <a className="inline-flex items-center gap-1 text-accent hover:underline" href={`${props.encountersHref}?start=${encounter.id}`}>
                                <Icon name="swords" />
                                {formatMessage(t.startEncounter, { name: encounter.name })}
                              </a>
                            )}
                          </div>
                        )}
                        <PlanDocView
                          entryId={entry.id}
                          doc={entry.payload.doc}
                          done={entry.payload.done}
                          onToggle={(headingId, done) =>
                            void updateEntry(entry.id, (payload) => ({ ...payload, done: done ? [...new Set([...payload.done, headingId])] : payload.done.filter((id) => id !== headingId) }))
                          }
                          targetTitle={targetTitle}
                          onNavigate={navigate}
                          backlinks={links}
                          labels={{ done: t.sectionDone, linkedFrom: t.linkedFrom, missing: t.linkMissing }}
                        />
                        {(links.get(`${entry.id}#`) ?? []).length > 0 && (
                          <p className="text-2xs text-fg-muted">
                            {t.linkedFrom}{' '}
                            {(links.get(`${entry.id}#`) ?? []).map((link, linkIndex) => (
                              <span key={link.entryId}>
                                {linkIndex > 0 && ', '}
                                <button type="button" className="realm-details-link" onClick={() => navigate(link.entryId, null)}>
                                  {link.title}
                                </button>
                              </span>
                            ))}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}

function FolderForm(props: { folder: OpenPlanFolder | null; folders: OpenPlanFolder[]; labels: Labels; onCancel: () => void; onSave: (payload: PlanFolderPayload) => Promise<void> }) {
  const { labels: t } = props;
  const [title, setTitle] = useState(props.folder?.payload.title ?? '');
  const [dated, setDated] = useState(props.folder ? props.folder.payload.plannedDate !== null : true);
  const [date, setDate] = useState(props.folder?.payload.plannedDate ?? new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!title.trim()) return setError(t.titleRequired);
    if (dated && !isPlanDate(date)) return setError(t.dateInvalid);
    setBusy(true);
    setError(null);
    const last = props.folders.reduce<number | null>((max, folder) => (max === null ? folder.payload.sort : Math.max(max, folder.payload.sort)), null);
    try {
      await props.onSave({ v: 1, title: title.trim(), plannedDate: dated ? date : null, sort: props.folder?.payload.sort ?? sortBetween(last, null) });
    } catch (err) {
      console.error('[planning] Saving a folder failed:', err);
      setError(err instanceof ContentRequestError && err.status === 409 ? t.conflict : t.saveFailed);
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-4 rounded-xl border border-line realm-surface p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2 className="font-serif text-xl font-bold text-heading">{props.folder ? t.editFolder : t.newFolder}</h2>
      {error && <Alert tone="danger">{error}</Alert>}
      <TextField label={t.folderTitle} value={title} onChange={setTitle} maxLength={PLAN_LIMITS.title} required placeholder={t.folderTitlePlaceholder} />
      <Checkbox checked={dated} onChange={setDated} label={t.folderDated} description={dated ? t.folderDatedHint : t.collectionHint} />
      {dated && (
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium text-fg">{t.folderDate}</span>
          <input type="date" className="realm-input" value={date} onChange={(event) => setDate(event.target.value)} required />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="save" busy={busy}>
          {t.save}
        </Button>
        <Button type="button" variant="ghost" onClick={props.onCancel} disabled={busy}>
          {t.cancel}
        </Button>
      </div>
    </form>
  );
}

function EntryForm(props: {
  entry: OpenPlanEntry | null;
  folderId: string;
  folders: OpenPlanFolder[];
  entries: OpenPlanEntry[];
  encounters: { id: string; name: string }[];
  dictionary: Dictionary;
  world: ReturnType<typeof useWorldGraph>;
  create: { campaignId: string; keys: CampaignKeys; identity: Identity };
  userId: string;
  editors: LiveEditor[];
  onCancel: () => void;
  onSave: (payload: PlanEntryPayload, id: string, live: LiveSession | null) => Promise<void>;
}) {
  const { dictionary } = props;
  // New entries get their id now, so their text can link to their own sections
  const [entryId] = useState(() => props.entry?.id ?? uuidV7());
  const t = dictionary.planning;
  const previous = props.entry?.payload;
  const [title, setTitle] = useState(previous?.title ?? '');
  const [type, setType] = useState<PlanEntryType>(previous?.type ?? 'scene');
  const [folderId, setFolderId] = useState(previous?.folderId ?? props.folderId);
  const [encounterId, setEncounterId] = useState(previous?.encounterId ?? '');
  const [placeId, setPlaceId] = useState<string | null>(previous?.placeId ?? null);
  const [doc, setDoc] = useState<PlanDoc>(previous?.doc ?? emptyPlanDoc());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Changes of others may still arrive while the form waits to save
  const docRef = useRef(doc);
  const changeDoc = useCallback((next: PlanDoc) => {
    docRef.current = next;
    setDoc(next);
  }, []);
  const sessionRef = useRef<LiveSession | null>(null);
  const onSession = useCallback((session: LiveSession | null) => {
    sessionRef.current = session;
  }, []);
  // Stored entries with the DM key are edited live (phase R)
  const live = props.entry !== null && Boolean(props.create.keys.keys.dm);

  const submit = async () => {
    if (!title.trim()) return setError(t.titleRequired);
    setBusy(true);
    setError(null);
    const target = props.entries.filter((entry) => entry.payload.folderId === folderId && entry.id !== props.entry?.id);
    const sort = previous && previous.folderId === folderId ? previous.sort : endSort(target);
    try {
      const session = sessionRef.current;
      if ((await session?.settle()) === 'waiting') {
        setError(t.saveFailed);
        setBusy(false);
        return;
      }
      await props.onSave({
        v: 1,
        folderId,
        sort,
        type,
        title: title.trim(),
        doc: docRef.current,
        done: previous?.done ?? [],
        played: previous?.played ?? false,
        encounterId: encounterId || null,
        placeId,
      }, entryId, session);
    } catch (err) {
      console.error('[planning] Saving an entry failed:', err);
      setError(err instanceof ContentRequestError && err.status === 409 ? t.conflict : t.saveFailed);
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-4 rounded-xl border border-line-accent realm-surface p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3 className="font-serif text-lg font-bold text-heading">{props.entry ? t.editEntry : t.newEntry}</h3>
      {error && <Alert tone="danger">{error}</Alert>}
      <TextField label={t.entryTitle} value={title} onChange={setTitle} maxLength={PLAN_LIMITS.title} required />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={t.entryType} value={type} options={PLAN_ENTRY_TYPES.map((value) => ({ value, label: t.types[value] }))} onChange={setType} />
        <SelectField label={t.folder} value={folderId} options={props.folders.map((folder) => ({ value: folder.id, label: folder.payload.title }))} onChange={setFolderId} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <WorldPicker
          label={t.place}
          graph={props.world.graph}
          value={placeId}
          onChange={setPlaceId}
          kind="any"
          labels={dictionary.world}
          types={dictionary.codex.types}
          create={{ ...props.create, onCreated: props.world.reload }}
        />
        {props.encounters.length > 0 || encounterId ? (
          <SelectField
            label={t.encounter}
            value={encounterId}
            options={[{ value: '', label: t.noEncounter }, ...props.encounters.map((item) => ({ value: item.id, label: item.name })), ...(encounterId && !props.encounters.some((item) => item.id === encounterId) ? [{ value: encounterId, label: t.encounterMissing }] : [])]}
            onChange={setEncounterId}
          />
        ) : null}
      </div>
      {live ? (
        <LivePlanText
          campaignId={props.create.campaignId}
          entryId={entryId}
          keys={props.create.keys}
          userId={props.userId}
          editors={props.editors}
          liveLabels={t.live}
          revision={props.entry?.handle.revision ?? 0}
          onSession={onSession}
          initial={doc}
          onChange={changeDoc}
          entries={props.entries}
          selfId={entryId}
          labels={t.editor}
          tableLabels={dictionary.ui.tables}
          clearLabel={t.clearSearch}
          placeholder={t.editor.placeholder}
        />
      ) : (
        <PlanTextEditor initial={doc} onChange={changeDoc} entries={props.entries} selfId={entryId} labels={t.editor} tableLabels={dictionary.ui.tables} clearLabel={t.clearSearch} placeholder={t.editor.placeholder} />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="save" busy={busy}>
          {t.save}
        </Button>
        <Button type="button" variant="ghost" onClick={props.onCancel} disabled={busy}>
          {t.cancel}
        </Button>
      </div>
    </form>
  );
}
