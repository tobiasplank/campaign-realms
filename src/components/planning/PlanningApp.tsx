/**
 * Planning module (phase P, redesign plan
 * 20261230_plan_redesign_foundation.md): DM roles prepare sessions in folders
 * with entries (scenes, encounters, NPC appearances, places, puzzles, notes)
 * whose sections link to each other. A folder can be played as a session;
 * during play sections are checked off, afterwards open entries move to the
 * next folder. Everything is 'gm' content, decrypted in the browser; co-DMs
 * share the folders.
 *
 * Folders, the entries of one and the open entry stand side by side; where
 * there is no room, one takes the place of the other (`.realm-plan`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import ModuleNew from '../base/ModuleNew';
import { LoadingNote } from '../base/Placeholder';
import SearchField from '../base/SearchField';
import { useBackStep } from '../base/useBackStep';
import { useSplit } from '../base/useSplit';
import { useUnsaved } from '../base/useUnsaved';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import IdentityGate from '../identity/IdentityGate';
import { useWorldGraph } from '../world/useWorldGraph';
import type { LiveEditor } from '../../lib/realtime/live';
import PlanEntryView from './PlanEntryView';
import PlanFolders, { PlanFound } from './PlanFolders';
import PlanFolderView from './PlanFolderView';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/identity';
import '../../i18n/parts/planning';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { fetchSessionFolders, postSessionAction, type LinkedSession } from '../../lib/campaign/sessionsClient';
import { checkDeletable, ContentRequestError } from '../../lib/campaignContent/client';
import { loadPreparedEncounters } from '../../lib/encounters/sources';
import { planDocText, planHeadings, sectionAnchor } from '../../lib/planning/doc';
import { backlinks, endSort, moveSort, nextFolder, openEntries, sortEntries, sortFolders, type PlanEntryPayload } from '../../lib/planning/entry';
import { saveLive, SeenTexts } from '../../lib/planning/liveSave';
import { deletePlanItem, loadPlanning, savePlanEntry, savePlanFolder, withoutItem, withSavedEntry, withSavedFolder, type OpenPlanEntry, type OpenPlanFolder, type PlanningLoad } from '../../lib/planning/store';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { scrollBehavior } from '../../lib/ui/motion';
import { showFailure, showToast, showUndoToast } from '../../lib/ui/toast';
import '../../styles/campaign.css';
import '../../styles/writing.css';

// Loaded when someone writes (fix plan S8)
const PlanForms = later(() => import('./PlanForms'), { spinner: true });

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

interface SessionState {
  running: { id: string; planFolderId?: string | null } | null;
  linked: LinkedSession[];
}

type Form = { kind: 'folder'; folder: OpenPlanFolder | null; dated: boolean } | { kind: 'entry'; entry: OpenPlanEntry | null; folderId: string };
type Asking = { kind: 'folder'; folder: OpenPlanFolder; count: number } | { kind: 'entry'; entry: OpenPlanEntry };

const LIVE_TABLES = ['campaign_content', 'campaign_sessions'] as const;

const inAddress = (name: string) => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name));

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
  const wide = useSplit();
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [load, setLoad] = useState<PlanningLoad | null>(null);
  const [sessions, setSessions] = useState<SessionState>({ running: null, linked: [] });
  const [encounters, setEncounters] = useState<{ id: string; name: string }[]>([]);
  const [failed, setFailed] = useState(false);
  // What someone opened; beside the list something always stands open
  const [openedFolder, setOpenedFolder] = useState<string | null>(() => inAddress('folder'));
  const [openedEntry, setOpenedEntry] = useState<string | null>(() => inAddress('entry'));
  const [form, setForm] = useState<Form | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [query, setQuery] = useState('');
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const world = useWorldGraph(props.campaignId, keys, identity, props.lang);
  const loadRef = useRef(load);
  loadRef.current = load;
  /** Stored texts of the open entry, version by version */
  const edited = form?.kind === 'entry' ? form.entry : null;
  const editedId = edited?.id ?? null;
  const seenTexts = useMemo(() => {
    const texts = new SeenTexts();
    if (edited) texts.note(edited);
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
  const folder = folders.find((item) => item.id === openedFolder) ?? folders.find((item) => item.id === sessions.running?.planFolderId) ?? folders[0] ?? null;
  const shownFolder = folder?.id ?? null;
  const entries = useMemo(() => sortEntries(allEntries.filter((entry) => entry.payload.folderId === shownFolder)), [allEntries, shownFolder]);
  // Beside the list the first entry still to play stands open, and stays when it is checked off
  const offered = useRef<string | null>(null);
  const chosen = entries.find((entry) => entry.id === openedEntry) ?? null;
  const entry = chosen ?? (wide ? (entries.find((item) => item.id === offered.current) ?? entries.find((item) => !item.payload.played) ?? entries[0] ?? null) : null);
  useEffect(() => {
    offered.current = entry?.id ?? null;
  }, [entry?.id]);
  const hits = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    return allEntries.filter((item) => {
      const place = item.payload.placeId ? (world.graph?.byId.get(item.payload.placeId)?.payload.title ?? '') : '';
      return `${item.payload.title} ${t.types[item.payload.type]} ${place} ${planDocText(item.payload.doc)}`.toLowerCase().includes(needle);
    });
  }, [allEntries, query, t.types, world.graph]);
  const level = hits ? 'folders' : chosen ? 'entry' : openedFolder && folder?.id === openedFolder ? 'folder' : 'folders';

  const showFolder = (id: string) => {
    setQuery('');
    setOpenedFolder(id);
    setOpenedEntry(null);
  };
  const showFolders = () => {
    setOpenedFolder(null);
    setOpenedEntry(null);
  };

  // What is open stays in the address, so a reload opens it again
  const address = useRef<{ folder: string | null; entry: string | null }>({ folder: null, entry: null });
  address.current = { folder: wide ? shownFolder : openedFolder, entry: chosen?.id ?? null };
  const loaded = load !== null;
  useEffect(() => {
    if (!loaded) return;
    const write = () => {
      const url = new URL(window.location.href);
      for (const name of ['folder', 'entry'] as const) {
        const id = address.current[name];
        if (id) url.searchParams.set(name, id);
        else url.searchParams.delete(name);
      }
      if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
    };
    write();
    // A step back brings the address of that step along
    const later = () => window.setTimeout(write);
    window.addEventListener('popstate', later);
    return () => window.removeEventListener('popstate', later);
  }, [loaded, wide, shownFolder, openedFolder, chosen?.id]);

  const unsaved = useUnsaved(form, () => setForm(null), dictionary.ui.close);
  const inside = !wide && level !== 'folders';
  useBackStep(inside || form !== null, () => {
    if (form !== null) return unsaved.leave() || inside;
    if (level === 'entry') {
      setOpenedEntry(null);
      return true;
    }
    showFolders();
    return false;
  });

  // Narrow: what opens begins at its top; going back leads to the row one came from
  const root = useRef<HTMLDivElement>(null);
  const before = useRef<{ level: string; row: string | null } | null>(null);
  const row = level === 'entry' ? (chosen?.id ?? null) : level === 'folder' ? openedFolder : null;
  useEffect(() => {
    if (!loaded) return;
    const last = before.current;
    before.current = { level, row };
    if (wide || !last || (last.level === level && last.row === row)) return;
    const depth = ['folders', 'folder', 'entry'];
    if (depth.indexOf(level) >= depth.indexOf(last.level)) {
      root.current?.scrollIntoView({ block: 'start' });
      root.current?.querySelector<HTMLElement>(`[data-part="${level}"] h1`)?.focus({ preventScroll: true });
    } else {
      const back = root.current?.querySelector<HTMLElement>(`[data-part="${level}"] [data-row="${last.row}"] button.realm-picture-rows__link`);
      back?.focus({ preventScroll: true });
      back?.scrollIntoView({ block: 'center' });
    }
  }, [level, row, wide, loaded]);

  // Jump to a section once its entry is on screen
  useEffect(() => {
    if (!pendingJump) return;
    const element = document.getElementById(pendingJump);
    if (!element) return;
    element.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    element.classList.add('realm-plan-section--target');
    window.setTimeout(() => element.classList.remove('realm-plan-section--target'), 2000);
    setPendingJump(null);
  }, [pendingJump, entry]);

  const navigate = (entryId: string, headingId: string | null) => {
    const target = allEntries.find((item) => item.id === entryId);
    if (!target) return;
    setQuery('');
    setOpenedFolder(target.payload.folderId);
    setOpenedEntry(entryId);
    if (headingId) setPendingJump(sectionAnchor(entryId, headingId));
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

  /** Entries not played yet go to the next session; one step takes them back */
  const moveOpen = async (from: OpenPlanFolder, to: OpenPlanFolder) => {
    const moving = openEntries(allEntries, from.id).map((item) => ({ id: item.id, sort: item.payload.sort }));
    setBusy(true);
    let sort = endSort(allEntries.filter((item) => item.payload.folderId === to.id));
    try {
      for (const { id } of moving) {
        const target = sort++;
        await updateEntry(id, (payload) => ({ ...payload, folderId: to.id, sort: target }));
      }
      showUndoToast(moving.length === 1 ? formatMessage(t.movedOne, { folder: to.payload.title }) : formatMessage(t.moved, { count: moving.length, folder: to.payload.title }), async () => {
        for (const { id, sort: previous } of moving) await updateEntry(id, (payload) => ({ ...payload, folderId: from.id, sort: previous }));
      });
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

  const running = sessions.running?.planFolderId ?? null;
  const playedAt = (id: string) => sessions.linked.filter((session) => session.planFolderId === id && session.endedAt).map((session) => session.startedAt).sort((x, y) => y.localeCompare(x));
  const next = folder ? nextFolder(folders, folder.id) : null;
  const encounterOf = (entry: OpenPlanEntry) => {
    const encounter = props.encountersHref && entry.payload.encounterId ? encounters.find((item) => item.id === entry.payload.encounterId) : null;
    return encounter ? { name: encounter.name, href: `${props.encountersHref}?start=${encounter.id}` } : null;
  };

  const deleteFolder = async (target: OpenPlanFolder) => {
    try {
      const inside = allEntries.filter((item) => item.payload.folderId === target.id);
      // All or nothing: one that has to stay for others keeps the folder whole
      await checkDeletable(props.campaignId, [target.id, ...inside.map((entry) => entry.id)]);
      for (const entry of inside) await removeItem(entry.id);
      await removeItem(target.id);
      showFolders();
      await reload();
      showToast(t.folderDeleted, 'success');
    } catch (err) {
      console.error('[planning] Deleting a folder failed:', err);
      showToast(t.deleteFailed, 'danger');
      await reload();
    }
  };
  const deleteEntry = async (target: OpenPlanEntry) => {
    try {
      await removeItem(target.id);
      if (openedEntry === target.id) setOpenedEntry(null);
      await reload();
    } catch (err) {
      console.error('[planning] Deleting an entry failed:', err);
      showToast(t.deleteFailed, 'danger');
    }
  };

  // A reload that fails keeps what is open: the form would lose its text
  if (failed && !load) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!load || !keys) return <LoadingNote>{t.loading}</LoadingNote>;

  if (form)
    return (
      <>
        <div {...unsaved.watch}>
          {form.kind === 'folder' ? (
            <PlanForms
              kind="folder"
              dictionary={dictionary}
              folder={form.folder}
              dated={form.dated}
              folders={folders}
              onCancel={unsaved.leave}
              onSave={async (payload) => {
                const saved = await savePlanFolder(props.campaignId, payload, form.folder, keys, identity);
                setLoad((state) => state && withSavedFolder(state, saved));
                await reload();
                setForm(null);
                showFolder(saved.id);
                showToast(t.folderSaved, 'success');
              }}
            />
          ) : (
            <PlanForms
              key={form.entry?.id ?? 'new'}
              kind="entry"
              dictionary={dictionary}
              entry={form.entry}
              folderId={form.folderId}
              folders={folders}
              entries={allEntries}
              encounters={encounters}
              world={world}
              create={{ campaignId: props.campaignId, keys, identity }}
              userId={props.userId}
              editors={props.editors}
              onCancel={unsaved.leave}
              onSave={async (payload, id, live) => {
                const entry = form.entry;
                const saved =
                  entry && live
                    ? await saveLive({
                        payload,
                        entry,
                        live,
                        seen: seenTexts,
                        save: (newer, previous) => savePlanEntry(props.campaignId, newer, previous, keys, identity, id),
                        fresh: async () => (await reload())?.entries.find((item) => item.id === id),
                        isConflict: (err) => err instanceof ContentRequestError && err.status === 409,
                      })
                    : await savePlanEntry(props.campaignId, payload, entry, keys, identity, id);
                // Also when the reload fails: the entry opened again must not show the text from before
                setLoad((state) => state && withSavedEntry(state, saved));
                await live?.saved(saved.handle.revision);
                await reload();
                setForm(null);
                setOpenedFolder(saved.payload.folderId);
                setOpenedEntry(saved.id);
                showToast(t.saved, 'success');
              }}
            />
          )}
        </div>
        {unsaved.question}
      </>
    );

  const unreadable = load.unreadable > 0 && <Alert tone="warning">{formatMessage(t.unreadable, { count: load.unreadable })}</Alert>;
  const newFolder = (dated: boolean) => setForm({ kind: 'folder', folder: null, dated });

  // Without a folder the whole page is one stage; its button opens the folder form
  if (!folder) {
    return (
      <>
        {unreadable}
        <KeyEmpty
          needs="dm"
          rows={['plan_folder', 'plan_entry']}
          size="stage"
          art="empty-planning"
          title={t.emptyPage.title}
          action={(first) => (
            <Button variant="primary" onClick={() => newFolder(true)}>
              {first ? t.emptyPage.action : t.newFolder}
            </Button>
          )}
        >
          {t.emptyPage.text}
        </KeyEmpty>
      </>
    );
  }

  const search = <SearchField label={t.search} value={query} onChange={setQuery} placeholder={t.searchPlaceholder} clearLabel={t.clearSearch} hideLabel />;
  const addEntry = (
    <Button variant="primary" className="w-full" onClick={() => setForm({ kind: 'entry', entry: null, folderId: folder.id })}>
      {t.addEntry}
    </Button>
  );
  const back = (to: 'folders' | 'folder', label: string, onClick: () => void) => (
    <Button variant="ghost" size="sm" icon="arrow-left" className={`-ml-2 realm-plan__back--${to}`} onClick={onClick}>
      {label}
    </Button>
  );

  return (
    <>
      {wide && (
        <div className="realm-module-top">
          <div className="realm-module-search">{search}</div>
          <div>{addEntry}</div>
        </div>
      )}
      <div ref={root} className="realm-plan" data-level={level} data-own-head={(!wide && level !== 'folders') || undefined}>
        <section data-part="folders" className="space-y-8" aria-label={t.foldersLabel}>
          {!wide && search}
          {unreadable}
          {hits ? (
            <PlanFound t={t} found={hits} folders={folders} onOpen={(entry) => navigate(entry.id, null)} />
          ) : (
            <PlanFolders t={t} lang={props.lang} folders={folders} entries={allEntries} running={running} playedAt={playedAt} current={wide ? folder.id : null} onOpen={showFolder} onNew={() => newFolder(wide)} />
          )}
          {!wide && level === 'folders' && !hits && (
            <ModuleNew>
              <Button variant="primary" className="w-full" onClick={() => newFolder(true)}>
                {t.planSession}
              </Button>
            </ModuleNew>
          )}
        </section>
        <section data-part="folder" className="space-y-6" aria-label={folder.payload.title}>
          <PlanFolderView
            key={folder.id}
            t={t}
            lang={props.lang}
            folder={folder}
            entries={entries}
            current={wide ? (entry?.id ?? null) : null}
            isRunning={running === folder.id}
            sessionRuns={sessions.running !== null}
            playedAt={playedAt(folder.id)}
            next={next}
            busy={busy}
            placeName={(id) => world.graph?.byId.get(id)?.payload.title ?? null}
            encounterHref={(item) => encounterOf(item)?.href ?? null}
            journalHref={props.journalHref}
            page={!wide}
            back={back('folders', t.back, wide ? () => setOpenedEntry(null) : showFolders)}
            onOpen={(item) => navigate(item.id, null)}
            onEdit={(item) => setForm({ kind: 'entry', entry: item, folderId: folder.id })}
            onDelete={(item) => setAsking({ kind: 'entry', entry: item })}
            onPlayed={(item, played) => void updateEntry(item.id, (payload) => ({ ...payload, played }))}
            onMove={(item, delta) => {
              const sort = moveSort(entries, item.id, delta);
              if (sort !== null) void updateEntry(item.id, (payload) => ({ ...payload, sort }));
            }}
            onEditFolder={() => setForm({ kind: 'folder', folder, dated: true })}
            onDeleteFolder={() => setAsking({ kind: 'folder', folder, count: entries.length })}
            onUse={() => void (sessions.running ? sessionAction({ action: 'folder', planFolderId: folder.id }, t.sessionLinked) : sessionAction({ action: 'start', planFolderId: folder.id }, t.sessionStarted))}
            onRelease={() => void sessionAction({ action: 'folder', planFolderId: null }, t.sessionUnlinked)}
            onMoveOpen={next && openEntries(allEntries, folder.id).length > 0 ? () => void moveOpen(folder, next) : undefined}
          />
          {!wide && level === 'folder' && <ModuleNew>{addEntry}</ModuleNew>}
        </section>
        <section data-part="entry" aria-label={entry?.payload.title ?? t.entryTitle}>
          {entry && (
            <PlanEntryView
              key={entry.id}
              dictionary={dictionary}
              lang={props.lang}
              entry={entry}
              graph={world.graph}
              codexHref={props.codexHref}
              encounter={encounterOf(entry)}
              links={links}
              typeOf={(id) => allEntries.find((item) => item.id === id)?.payload.type ?? null}
              targetTitle={targetTitle}
              onNavigate={navigate}
              onSection={(headingId, done) => void updateEntry(entry.id, (payload) => ({ ...payload, done: done ? [...new Set([...payload.done, headingId])] : payload.done.filter((id) => id !== headingId) }))}
              onPlayed={(played) => void updateEntry(entry.id, (payload) => ({ ...payload, played }))}
              onEdit={() => setForm({ kind: 'entry', entry, folderId: entry.payload.folderId })}
              onDelete={() => setAsking({ kind: 'entry', entry })}
              onRemoveAi={async () => {
                const current = loadRef.current?.entries.find((item) => item.id === entry.id);
                if (!current) return;
                const saved = await savePlanEntry(props.campaignId, { ...current.payload, ai: false }, current, keys, identity);
                setLoad((state) => state && withSavedEntry(state, saved));
                await reload();
              }}
              page={!wide}
              back={back('folder', folder.payload.title, () => setOpenedEntry(null))}
            />
          )}
        </section>
      </div>
      <ConfirmDialog
        open={asking !== null}
        title={asking?.kind === 'entry' ? t.entryQuestion : t.folderQuestion}
        keepLabel={asking?.kind === 'entry' ? t.keepEntry : t.keepFolder}
        label={t.delete}
        closeLabel={dictionary.ui.close}
        onClose={() => setAsking(null)}
        onConfirm={() => {
          const target = asking;
          setAsking(null);
          if (target) void (target.kind === 'entry' ? deleteEntry(target.entry) : deleteFolder(target.folder));
        }}
      >
        {asking?.kind === 'entry'
          ? formatMessage(t.entryQuestionText, { name: asking.entry.payload.title })
          : asking && (asking.count === 0 ? t.folderQuestionEmpty : asking.count === 1 ? t.folderQuestionOne : formatMessage(t.folderQuestionText, { count: asking.count }))}
      </ConfirmDialog>
    </>
  );
}
