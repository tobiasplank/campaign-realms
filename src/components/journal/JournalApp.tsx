/**
 * The campaign journal (alpha A4; redesign, plan
 * 20261230_plan_redesign_foundation.md): a list and what is open of it side by
 * side, on narrow screens one after the other. Party journal with comments, the
 * member's private journal and the play sessions with their reports.
 * Everything is decrypted in the browser; DM roles also delete ended
 * sessions and their reports. Who writes party entries is a campaign setting.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import EmptyArt from '../base/EmptyArt';
import ModuleNew from '../base/ModuleNew';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import { useConfirmation } from '../base/ConfirmBar';
import { deleteSession } from '../../lib/campaign/sessionsClient';
import { isDayOnly } from '../../lib/campaign/sessionTimer';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import PictureRow from '../base/PictureRow';
import { LoadingNote } from '../base/Placeholder';
import { useBackStep } from '../base/useBackStep';
import { useUnsaved } from '../base/useUnsaved';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import AiTag from '../campaign/assistant/AiTag';
import { SheetLinkProvider } from '../character/SheetLink';
import IdentityGate from '../identity/IdentityGate';
import { useSplit } from '../base/useSplit';
import { WorldLink } from '../world/WorldLink';
import { useWorldGraph } from '../world/useWorldGraph';
import { MentionProvider, MentionText, VeilProvider, useMentionDirectory, type VeilScope } from '../mentions/mentions';
import JournalComments from './JournalComments';
import JournalEntryView from './JournalEntryView';
import { deleteFragments, keepPassages, loadFragments, passagesOf, resolveVeils, saveFragments, veilIdsOf, type OpenFragment } from '../../lib/textFragments';
import { audienceLabel, DM_ONLY } from '../../lib/wiki/audience';
import { fetchWikiRecipients } from '../../lib/wiki/store';
import { loadParties } from '../../lib/campaign/parties';
import { localize } from '../../lib/srd/content';
import { replaceMentions } from '../../lib/mentions';
import { currentDateText, useCalendar } from '../calendar/useCalendar';
import { downloadText, exportFileName, journalMarkdown, type ExportEntry, type ExportSection } from '../../lib/journal/export';
import { worldPath } from '../../lib/world';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/identity';
import '../../i18n/parts/base';
import '../../i18n/parts/journal';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { characterNames } from '../../lib/campaign/characterCards';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { dayLabel, shortDay } from '../../lib/ui/dayDividers';
import { showFailure, showToast } from '../../lib/ui/toast';
import '../../styles/campaign.css';
import '../../styles/writing.css';
import { matchesJournalQuery } from '../../lib/journal/entry';
import { rowText } from '../../lib/journal/rowText';
import {
  deleteJournalContent,
  deletePrivateEntry,
  fetchJournalState,
  loadPartyJournal,
  openPrivateEntries,
  saveJournalComment,
  savePartyEntry,
  savePrivateEntry,
  type JournalState,
  type OpenJournalEntry,
  type OpenPrivateEntry,
  type PartyJournal,
} from '../../lib/journal/store';
import FormerNote from '../campaign/former/FormerNote';

export interface JournalMember {
  id: string;
  name: string;
}

interface JournalAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  isDm: boolean;
  members: JournalMember[];
  /** Characters of the campaign (names come from their encrypted cards) */
  records: CampaignCharacterRecord[];
  /** Codex page of the campaign when the module is on: places link to their article */
  codexHref: string | null;
  /** Quest page when the module is on: quests can be mentioned */
  questsHref: string | null;
  campaignTitle: string;
}

type JournalTab = 'party' | 'private' | 'sessions';

export type Editing =
  | { kind: 'party'; entry: OpenJournalEntry | null }
  | { kind: 'report'; entry: OpenJournalEntry | null; sessionId: string }
  | { kind: 'private'; entry: OpenPrivateEntry | null };

const LIVE_TABLES = ['campaign_content', 'campaign_sessions'] as const;
const FILTER_ALL = 'all';
const FILTER_MINE = 'mine';
const FILTER_NO_SESSION = 'none';
/** How much of a text the list shows on narrow screens, where nothing stands beside it */
const EXCERPT = 110;

const JournalForm = later(() => import('./JournalForm'));

function Journal({ identity, dictionary, ...props }: JournalAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.journal;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [party, setParty] = useState<PartyJournal | null>(null);
  const [state, setState] = useState<JournalState | null>(null);
  const [privateEntries, setPrivateEntries] = useState<OpenPrivateEntry[]>([]);
  const [privateUnreadable, setPrivateUnreadable] = useState(0);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [fragments, setFragments] = useState<Map<string, OpenFragment[]>>(new Map());
  const [parties, setParties] = useState<{ id: string; name: string }[]>([]);
  const [failed, setFailed] = useState(false);
  // `?tab=sessions` (from the planning module) opens a tab directly
  const [tab, setTab] = useState<JournalTab>(() => {
    const wanted = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('tab');
    return wanted === 'private' || wanted === 'sessions' ? wanted : 'party';
  });
  const [editing, setEditing] = useState<Editing | null>(null);
  /** What the reader chose in the list of the open tab */
  const [opened, setOpened] = useState<string | null>(null);
  const wide = useSplit();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(FILTER_ALL);
  const world = useWorldGraph(props.campaignId, keys, identity, props.lang);
  const calendar = useCalendar(props.campaignId, keys, identity);
  const mentions = useMentionDirectory({
    campaignId: props.campaignId,
    keys,
    identity,
    lang: props.lang,
    dictionary,
    records: props.records,
    graph: world.graph,
    quests: props.questsHref !== null,
    codexHref: props.codexHref,
    questsHref: props.questsHref,
    characterNames: names,
  });
  // Exports resolve mentions to the names this reader sees
  // and secret passages to what this reader may read
  const plain = (text: string, entry?: OpenJournalEntry) =>
    replaceMentions(entry ? resolveVeils(text, passagesOf(fragments.get(entry.id)), entry.payload.veils, dictionary.secretPassages.veilLabel, (passage) => formatMessage(dictionary.secretPassages.exportMark, { text: passage })) : text, (ref) => mentions.resolve(ref)?.name ?? dictionary.mentions.unknown);

  const reload = useCallback(async () => {
    try {
      const campaignKeys = await ensureCampaignKeys(props.campaignId, identity);
      const [journal, journalState, passages] = await Promise.all([
        loadPartyJournal(props.campaignId, campaignKeys, identity),
        fetchJournalState(props.campaignId),
        loadFragments(props.campaignId, campaignKeys, identity).catch(() => new Map<string, OpenFragment[]>()),
      ]);
      const opened = await openPrivateEntries(props.campaignId, journalState.entries, identity);
      setKeys(campaignKeys);
      setParty(journal);
      setFragments(passages);
      setState(journalState);
      setPrivateEntries(opened.entries);
      setPrivateUnreadable(opened.unreadable);
      setFailed(false);
    } catch (err) {
      console.error('[journal] Loading the journal failed:', err);
      setFailed(true);
    }
  }, [props.campaignId, identity]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(props.campaignId, LIVE_TABLES, () => void reload());

  // Links from mentions (#journal-entry-<id>) open the entry once it is there, a report with its session
  const [wanted, setWanted] = useState<string | null>(null);
  useEffect(() => {
    const read = () => window.location.hash.startsWith('#journal-entry-') && setWanted(window.location.hash.slice('#journal-entry-'.length));
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  useEffect(() => {
    if (!party || !wanted) return;
    setWanted(null);
    const entry = party.entries.find((item) => item.id === wanted);
    if (!entry) return;
    const report = entry.payload.type === 'session';
    setTab(report ? 'sessions' : 'party');
    setQuery('');
    setFilter(FILTER_ALL);
    setEditing(null);
    setOpened(report ? entry.payload.sessionId : entry.id);
  }, [party, wanted]);

  // Narrow: an entry takes the place of the list and gives it back; the back button does the same
  const list = useRef<HTMLElement>(null);
  const entryArea = useRef<HTMLElement>(null);
  const cameFrom = useRef<string | null>(null);
  useEffect(() => {
    const before = cameFrom.current;
    cameFrom.current = opened;
    if (before === opened || wide) return;
    if (opened) {
      entryArea.current?.scrollIntoView({ block: 'start' });
      entryArea.current?.querySelector<HTMLElement>('.realm-split__back')?.focus({ preventScroll: true });
    } else {
      const row = list.current?.querySelector<HTMLElement>(`[data-row="${before}"] button`);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'center' });
    }
  }, [opened, wide]);
  const unsaved = useUnsaved(editing, () => setEditing(null), dictionary.ui.close);
  useBackStep((opened !== null && !wide) || editing !== null, () => {
    if (editing !== null) return unsaved.leave() || (opened !== null && !wide);
    setOpened(null);
    return false;
  });

  useEffect(() => {
    let active = true;
    void characterNames(props.campaignId, props.records, identity)
      .catch(() => new Map<string, string>())
      .then((map) => {
        if (active) setNames(map);
      });
    return () => {
      active = false;
    };
  }, [props.campaignId, props.records, identity]);

  // Parties for the audience of secret passages (DM roles hide passages)
  useEffect(() => {
    if (!props.isDm || !keys) return;
    let active = true;
    void loadParties(props.campaignId, keys, identity, (text) => localize(text, props.lang, ['en']))
      .catch(() => [])
      .then((list) => {
        if (active) setParties(list.map((entry) => ({ id: entry.id, name: localize(entry.name, props.lang, ['en']) })));
      });
    return () => {
      active = false;
    };
  }, [props.isDm, props.campaignId, props.lang, keys, identity]);

  const audienceNames = useMemo(() => ({ parties: new Map(parties.map((entry) => [entry.id, entry.name])), characters: names }), [parties, names]);
  /** Names an audience; `withAuthor` when the entry's author reads every passage too */
  const passageAudience = useCallback(
    (key: string, withAuthor: boolean) => {
      if (!withAuthor) return audienceLabel(key, audienceNames, { dmOnly: dictionary.codex.audience.dmOnly, unknown: dictionary.codex.audience.unknown });
      if (key === DM_ONLY) return t.secrets.dmAndAuthor;
      return formatMessage(t.secrets.withAuthor, { audience: audienceLabel(key, audienceNames, { dmOnly: dictionary.codex.audience.dmOnly, unknown: dictionary.codex.audience.unknown }) });
    },
    [audienceNames, dictionary, t],
  );
  const veilScopeOf = (entry: OpenJournalEntry): VeilScope => {
    const list = fragments.get(entry.id) ?? [];
    return {
      passages: passagesOf(list),
      hints: entry.payload.veils,
      veilLabel: dictionary.secretPassages.veilLabel,
      secretTitle: (id) => {
        const fragment = list.find((item) => item.id === id);
        return fragment ? formatMessage(dictionary.secretPassages.onlyFor, { audience: passageAudience(fragment.payload.audience, (fragment.payload.also ?? []).length > 0) }) : undefined;
      },
    };
  };

  const memberNames = useMemo(() => new Map(props.members.map((member) => [member.id, member.name])), [props.members]);
  const ownCharacterIds = useMemo(() => props.records.filter((record) => record.owner.id === props.userId).map((record) => record.id), [props.records, props.userId]);
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(props.lang, { dateStyle: 'medium', timeStyle: 'short' }), [props.lang]);
  const dayFormat = useMemo(() => new Intl.DateTimeFormat(props.lang, { dateStyle: 'medium' }), [props.lang]);
  const timeFormat = useMemo(() => new Intl.DateTimeFormat(props.lang, { timeStyle: 'short' }), [props.lang]);
  const sessions = useMemo(() => state?.sessions ?? [], [state]);
  const sessionLabel = useCallback(
    (sessionId: string | null) => {
      const session = sessions.find((item) => item.id === sessionId);
      return session ? formatMessage(t.entry.session, { date: shortDay(session.startedAt, props.lang) }) : null;
    },
    [sessions, t, props.lang],
  );

  const confirmation = useConfirmation(t.form.cancel);

  if (failed && !party) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!party || !state || !keys) return <LoadingNote>{t.loading}</LoadingNote>;

  const entries = party.entries.filter((entry) => entry.payload.type === 'entry');
  const reports = party.entries.filter((entry) => entry.payload.type === 'session');
  const commentsOf = (entryId: string) => party.comments.filter((comment) => comment.payload.entryId === entryId);
  /** null: a former member, whose name is gone */
  const authorName = (entry: OpenJournalEntry): string | null => {
    const author = entry.payload.author;
    if (author.kind === 'character') return names.get(author.characterId) ?? t.unknownCharacter;
    return (entry.record.creatorId && memberNames.get(entry.record.creatorId)) || entry.record.author?.name || null;
  };
  const byAuthor = (entry: OpenJournalEntry) => {
    const name = authorName(entry);
    return name ? formatMessage(t.entry.by, { name }) : t.entry.byFormer;
  };
  const assignedName = (entry: OpenJournalEntry) => {
    if (entry.payload.assignedCharacterId) return names.get(entry.payload.assignedCharacterId) ?? t.unknownCharacter;
    if (entry.payload.assignedUserId) return memberNames.get(entry.payload.assignedUserId) ?? t.unknownAuthor;
    return null;
  };

  /** The entry's author when it isn't this DM: they read every hidden passage of it */
  const authorOf = (entry: OpenJournalEntry | null): string | null => {
    const creator = entry?.record.creatorId ?? null;
    return creator && creator !== props.userId ? creator : null;
  };

  const filteredEntries = entries.filter((entry) => {
    if (!matchesJournalQuery(entry.payload, query)) return false;
    if (filter === FILTER_MINE) return entry.payload.assignedUserId === props.userId || (!!entry.payload.assignedCharacterId && ownCharacterIds.includes(entry.payload.assignedCharacterId));
    if (filter === FILTER_NO_SESSION) return !entry.payload.sessionId;
    if (filter !== FILTER_ALL) return entry.payload.sessionId === filter;
    return true;
  });
  const filteredPrivate = privateEntries.filter((entry) => matchesJournalQuery(entry.payload, query));
  const removePrivate = async (id: string) => {
    try {
      await deletePrivateEntry(props.campaignId, id);
      setOpened(null);
      showToast(t.deleted);
      await reload();
    } catch (err) {
      console.error('[journal] Deleting a private entry failed:', err);
      showToast(t.deleteFailed, 'danger');
    }
  };

  /** DM roles: deletes an ended session with its report; its journal entries stay without a session */
  const removeSession = async (sessionId: string, report: OpenJournalEntry | null) => {
    try {
      if (report) {
        await deleteJournalContent(props.campaignId, report.id);
        await deleteFragments(props.campaignId, fragments.get(report.id) ?? []);
      }
      await deleteSession(props.campaignId, sessionId);
      setOpened(null);
      if (filter === sessionId) setFilter(FILTER_ALL);
      showToast(t.sessions.sessionDeleted);
      await reload();
    } catch (err) {
      console.error('[journal] Deleting a session failed:', err);
      showFailure(err, t.deleteFailed);
    }
  };

  /** Three dots of a play session: what DM roles may delete of it */
  const sessionMenu = (session: { id: string; startedAt: string; endedAt: string | null }, report: OpenJournalEntry | null) => {
    if (!props.isDm) return null;
    const date = shortDay(session.startedAt, props.lang);
    const items: ActionMenuItem[] = [];
    if (report) {
      items.push({
        id: 'delete-report',
        label: t.sessions.deleteReport,
        icon: 'trash',
        tone: 'danger',
        onSelect: () => confirmation.ask({ key: session.id, text: formatMessage(t.sessions.deleteReportQuestion, { date }), label: t.sessions.deleteReport, run: () => removeContent(report.id) }),
      });
    }
    // A running session is ended first (cockpit); the database refuses it otherwise
    if (session.endedAt) {
      items.push({
        id: 'delete-session',
        label: t.sessions.deleteSession,
        icon: 'trash',
        tone: 'danger',
        onSelect: () => confirmation.ask({ key: session.id, text: formatMessage(t.sessions.deleteSessionQuestion, { date }), label: t.sessions.deleteSession, run: () => removeSession(session.id, report) }),
      });
    }
    return items.length > 0 ? <ActionMenu label={formatMessage(t.sessions.actions, { date })} items={items} /> : null;
  };

  /** `leave`: what is open goes, so the reader stands before the list again */
  const removeContent = async (id: string, leave = false) => {
    try {
      await deleteJournalContent(props.campaignId, id);
      // Its secret passages go too; a player author may not delete them, the
      // DM browsers' reconciler removes them later (deleteFragments only for DM roles)
      if (props.isDm) await deleteFragments(props.campaignId, fragments.get(id) ?? []);
      if (leave) setOpened(null);
      showToast(t.deleted);
      await reload();
    } catch (err) {
      console.error('[journal] Deleting failed:', err);
      showToast(t.deleteFailed, 'danger');
    }
  };

  const placeText = (placeId: string | null | undefined) =>
    placeId && world.graph ? worldPath(world.graph, placeId).map((node) => node.payload.title).join(' > ') : '';

  const exportJournal = () => {
    const now = new Date();
    // Date and time, so two sessions on one day stay apart
    const sessionHeading = (session: { startedAt: string; endedAt: string | null }) => formatMessage(t.filters.session, { date: (isDayOnly(session) ? dayFormat : dateFormat).format(new Date(session.startedAt)) });
    let sections: ExportSection[];
    if (tab === 'private') {
      sections = [
        {
          heading: t.tabs.private,
          entries: [...privateEntries].reverse().map((entry): ExportEntry => ({
            title: entry.payload.title,
            text: plain(entry.payload.text),
            createdAt: entry.createdAt,
            meta: [sessionLabel(entry.payload.sessionId) ?? ''].filter(Boolean),
          })),
        },
      ];
    } else {
      const toExport = (entry: OpenJournalEntry): ExportEntry => ({
        title: entry.payload.type === 'session' ? [t.entry.sessionReport, entry.payload.title].filter(Boolean).join(' · ') : entry.payload.title,
        text: plain(entry.payload.text, entry),
        createdAt: entry.record.createdAt,
        meta: [
          entry.payload.type === 'entry' ? byAuthor(entry) : '',
          entry.payload.inGameDate ? formatMessage(t.entry.inGame, { date: entry.payload.inGameDate }) : '',
          placeText(entry.payload.placeId),
          assignedName(entry) ? formatMessage(t.entry.assignedTo, { name: assignedName(entry) ?? '' }) : '',
        ].filter(Boolean),
        comments: commentsOf(entry.id).map((comment) => ({
          author: (comment.record.creatorId && memberNames.get(comment.record.creatorId)) || comment.record.author?.name || dictionary.ui.formerMember,
          createdAt: comment.record.createdAt,
          text: plain(comment.payload.text),
        })),
      });
      const oldestFirst = [...party.entries].reverse();
      sections = [...sessions].reverse().map((session) => ({
        heading: sessionHeading(session),
        entries: [
          ...oldestFirst.filter((entry) => entry.payload.type === 'session' && entry.payload.sessionId === session.id),
          ...oldestFirst.filter((entry) => entry.payload.type === 'entry' && entry.payload.sessionId === session.id),
        ].map(toExport),
      }));
      sections.push({ heading: t.filters.noSession, entries: oldestFirst.filter((entry) => entry.payload.type === 'entry' && !sessions.some((session) => session.id === entry.payload.sessionId)).map(toExport) });
    }
    const markdown = journalMarkdown(
      {
        title: `${props.campaignTitle}: ${tab === 'private' ? t.tabs.private : t.tabs.party}`,
        subtitle: formatMessage(t.export.exportedOn, { date: dateFormat.format(now) }),
        sections,
        commentsHeading: t.comments.title,
        untitled: t.export.untitled,
      },
      (iso) => dateFormat.format(new Date(iso)),
    );
    downloadText(exportFileName(tab === 'private' ? t.export.privateFile : t.export.partyFile, props.campaignTitle, now), markdown);
  };

  /** Stores an entry without its AI mark (its author or DM roles; private entries only their author) */
  const removePartyAi = async (entry: OpenJournalEntry) => {
    await savePartyEntry(props.campaignId, { ...entry.payload, ai: false }, entry, keys, identity);
    await reload();
  };
  const removePrivateAi = async (entry: OpenPrivateEntry) => {
    await savePrivateEntry(props.campaignId, { ...entry.payload, ai: false }, entry, identity);
    await reload();
  };
  const mayEdit = (entry: OpenJournalEntry) => entry.record.creatorId === props.userId || props.isDm;

  const comments = (count: number) => (count === 1 ? t.entry.commentsOne : formatMessage(t.entry.comments, { count }));
  const inside = (count: number) => (count === 1 ? t.sessions.countOne : formatMessage(t.sessions.count, { count }));
  const excerpt = (text: string) => {
    const line = text.replace(/\s+/g, ' ').trim();
    return line.length > EXCERPT ? `${line.slice(0, EXCERPT).replace(/\s+\S*$/, '')} …` : line;
  };
  const reportOf = (sessionId: string) => reports.find((entry) => entry.payload.sessionId === sessionId) ?? null;
  const entriesOf = (sessionId: string) => entries.filter((entry) => entry.payload.sessionId === sessionId);
  const sessionTime = (session: { startedAt: string; endedAt: string | null }) =>
    isDayOnly(session)
      ? t.sessions.dayOnly
      : session.endedAt
        ? formatMessage(t.sessions.time, { from: timeFormat.format(new Date(session.startedAt)), to: timeFormat.format(new Date(session.endedAt)) })
        : formatMessage(t.sessions.runningSince, { day: dayLabel(session.startedAt, props.lang).toLocaleLowerCase(props.lang), time: timeFormat.format(new Date(session.startedAt)) });
  const privateTitle = (entry: OpenPrivateEntry) => entry.payload.title || formatMessage(t.entry.untitled, { date: shortDay(entry.createdAt, props.lang) });
  const partyDetail = (entry: OpenJournalEntry) =>
    [byAuthor(entry), assignedName(entry) ? formatMessage(t.entry.assignedShort, { name: assignedName(entry) ?? '' }) : shortDay(entry.record.createdAt, props.lang)].join(', ');

  /** What the list of the open tab shows */
  const rows: { id: string; name: string; detail: string; text: string; more: string | null }[] =
    tab === 'party'
      ? filteredEntries.map((entry) => ({
          id: entry.id,
          name: entry.payload.title,
          detail: partyDetail(entry),
          text: rowText(entry.payload, fragments.get(entry.id), dictionary.secretPassages.veilLabel),
          more: commentsOf(entry.id).length > 0 ? comments(commentsOf(entry.id).length) : null,
        }))
      : tab === 'private'
        ? filteredPrivate.map((entry) => ({ id: entry.id, name: privateTitle(entry), detail: shortDay(entry.createdAt, props.lang), text: entry.payload.text, more: null }))
        : sessions.map((session) => {
            const report = reportOf(session.id);
            const written = entriesOf(session.id).length;
            return {
              id: session.id,
              name: shortDay(session.startedAt, props.lang),
              detail: sessionTime(session),
              text: report ? rowText(report.payload, fragments.get(report.id), dictionary.secretPassages.veilLabel) : '',
              more: written > 0 ? inside(written) : null,
            };
          });
  // Beside the list always something is open; on narrow screens only what was chosen
  const shown = opened && (rows.some((row) => row.id === opened) || !wide) ? opened : wide ? (rows[0]?.id ?? null) : null;
  const pick = (next: JournalTab) => {
    setTab(next);
    setOpened(null);
    setQuery('');
  };
  const openEntry = (id: string) => {
    setTab('party');
    setFilter(FILTER_ALL);
    setQuery('');
    setOpened(id);
  };

  const subtitle = editing?.kind === 'report' ? (sessionLabel(editing.sessionId) ?? t.tabs.sessions) : editing?.kind === 'private' ? t.tabs.private : t.tabs.party;
  if (editing)
    return (
      <MentionProvider value={mentions}>
        <div {...unsaved.watch}>
        <JournalForm
          key={`${editing.kind}:${editing.entry?.id ?? 'new'}:${editing.kind === 'report' ? editing.sessionId : ''}`}
          t={t}
          dictionary={dictionary}
          editing={editing}
          isDm={props.isDm}
          mode={state.settings.authors}
          ownCharacterIds={ownCharacterIds}
          names={names}
          members={props.members}
          records={props.records}
          world={world.graph}
          worldLabels={dictionary.world}
          typeLabels={dictionary.codex.types}
          currentDate={currentDateText(calendar.calendar, dictionary.calendar)}
          subtitle={subtitle}
          worldCreate={props.isDm ? { campaignId: props.campaignId, keys, identity, onCreated: world.reload } : undefined}
          sessionOptions={sessions.map((session) => ({ value: session.id, label: shortDay(session.startedAt, props.lang) }))}
          defaultSessionId={sessions.find((session) => !session.endedAt)?.id ?? null}
          onCancel={unsaved.leave}
          secrets={
            props.isDm && editing.kind !== 'private'
              ? {
                  initial: editing.entry ? (fragments.get(editing.entry.id) ?? []) : [],
                  audiences: { parties, characters: [...names].map(([id, name]) => ({ id, name })) },
                  withAuthor: authorOf(editing.entry) !== null,
                  labelOf: passageAudience,
                }
              : undefined
          }
          onSave={async (result) => {
            let saved = editing.kind === 'report' ? editing.sessionId : '';
            if (result.kind === 'private') saved = (await savePrivateEntry(props.campaignId, result.payload, editing.kind === 'private' ? editing.entry : null, identity)).id;
            else {
              const previous = editing.kind !== 'private' ? editing.entry : null;
              const before = previous ? (fragments.get(previous.id) ?? []) : [];
              let payload = result.payload;
              if (!props.isDm && previous) payload = keepPassages(payload, previous.payload);
              const handle = await savePartyEntry(props.campaignId, payload, previous, keys, identity);
              if (editing.kind === 'party') saved = handle.id;
              if (props.isDm && (result.fragments.length > 0 || before.length > 0)) {
                const recipients = await fetchWikiRecipients(props.campaignId, identity);
                const author = authorOf(previous);
                await saveFragments(props.campaignId, handle.id, payload.text, result.fragments, before, recipients, keys, identity, undefined, author ? [author] : []);
              }
            }
            showToast(t.saved);
            await reload();
            setEditing(null);
            setOpened(saved);
          }}
        />
        </div>
        {unsaved.question}
      </MentionProvider>
    );

  /** What an entry's reader learns about its marked passages: DM roles who reads them, everyone else that not all do */
  const markedNote = (entry: OpenJournalEntry) => {
    const inText = new Set(veilIdsOf(entry.payload.text));
    const passages = (fragments.get(entry.id) ?? []).filter((fragment) => inText.has(fragment.id));
    if (passages.length === 0) return null;
    if (!props.isDm) return t.entry.markedSome;
    const audiences = [
      ...new Set(
        passages.map(({ payload }) => {
          const withAuthor = (payload.also ?? []).length > 0;
          // Inside the sentence the DM roles are named, "DMs only" stands alone
          return payload.audience === DM_ONLY && !withAuthor ? t.entry.markedDms : passageAudience(payload.audience, withAuthor);
        }),
      ),
    ];
    // Passages can have different readers: "or", so nobody seems to read them all
    return formatMessage(audiences.length > 1 ? t.entry.markedForEach : t.entry.markedFor, {
      audiences: new Intl.ListFormat(props.lang, { type: 'disjunction' }).format(audiences),
    });
  };
  const veiled = (entry: OpenJournalEntry) =>
    entry.payload.text && (
      <VeilProvider value={veilScopeOf(entry)}>
        <MentionText text={entry.payload.text} />
      </VeilProvider>
    );
  const changes = (onEdit: () => void, onDelete: () => void) => (
    <>
      <Button variant="ghost" icon="pencil" onClick={onEdit}>
        {t.entry.edit}
      </Button>
      <Button variant="danger" onClick={onDelete}>
        {t.entry.delete}
      </Button>
    </>
  );

  const view = (): ReactNode => {
    if (tab === 'party') {
      const entry = entries.find((item) => item.id === shown);
      if (!entry) return null;
      const place = entry.payload.placeId;
      return (
        <JournalEntryView
          key={entry.id}
          id={entry.id}
          title={entry.payload.title}
          about={[
            byAuthor(entry),
            sessionLabel(entry.payload.sessionId) ?? shortDay(entry.record.createdAt, props.lang),
            entry.payload.inGameDate && formatMessage(t.entry.inGameShort, { date: entry.payload.inGameDate }),
            assignedName(entry) && formatMessage(t.entry.assignedShort, { name: assignedName(entry) ?? '' }),
          ]}
          marks={
            (place || entry.payload.ai) && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                {place && <WorldLink graph={world.graph} id={place} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} shared short />}
                <AiTag lang={props.lang} marked={entry.payload.ai} onRemove={mayEdit(entry) ? () => removePartyAi(entry) : undefined} />
              </div>
            )
          }
          text={veiled(entry)}
          marked={markedNote(entry)}
          actions={
            mayEdit(entry) &&
            changes(
              () => setEditing({ kind: 'party', entry }),
              () => confirmation.ask({ key: entry.id, text: formatMessage(t.entry.deleteQuestion, { entry: entry.payload.title }), label: t.entry.delete, run: () => removeContent(entry.id, true) }),
            )
          }
          bar={confirmation.bar(entry.id)}
          former={<FormerNote rows={[entry.handle, ...(fragments.get(entry.id) ?? []).map((fragment) => fragment.handle)]} isDm={props.isDm} />}
        >
          <JournalComments
            t={t}
            lang={props.lang}
            comments={commentsOf(entry.id)}
            userId={props.userId}
            isDm={props.isDm}
            memberNames={memberNames}
            onSubmit={async (text) => {
              await saveJournalComment(props.campaignId, entry.id, text, null, keys, identity);
              await reload();
            }}
            onDelete={removeContent}
          />
        </JournalEntryView>
      );
    }
    if (tab === 'private') {
      const entry = privateEntries.find((item) => item.id === shown);
      return (
        entry && (
          <JournalEntryView
            key={entry.id}
            id={entry.id}
            title={privateTitle(entry)}
            about={[shortDay(entry.createdAt, props.lang), sessionLabel(entry.payload.sessionId)]}
            marks={entry.payload.ai && <AiTag lang={props.lang} marked={entry.payload.ai} onRemove={() => removePrivateAi(entry)} />}
            text={entry.payload.text && <MentionText text={entry.payload.text} />}
            actions={changes(
              () => setEditing({ kind: 'private', entry }),
              () => confirmation.ask({ key: entry.id, text: t.entry.deletePrivateQuestion, label: t.entry.delete, run: () => removePrivate(entry.id) }),
            )}
            bar={confirmation.bar(entry.id)}
          />
        )
      );
    }
    const session = sessions.find((item) => item.id === shown);
    if (!session) return null;
    const report = reportOf(session.id);
    const written = entriesOf(session.id);
    return (
      <JournalEntryView
        key={session.id}
        id={report?.id ?? session.id}
        title={report?.payload.title || formatMessage(t.entry.session, { date: shortDay(session.startedAt, props.lang) })}
        about={[report?.payload.title && shortDay(session.startedAt, props.lang), sessionTime(session), report?.payload.inGameDate && formatMessage(t.entry.inGameShort, { date: report.payload.inGameDate })]}
        marks={report?.payload.ai && <AiTag lang={props.lang} marked={report.payload.ai} onRemove={mayEdit(report) ? () => removePartyAi(report) : undefined} />}
        text={report ? veiled(report) : <p className="text-fg-secondary">{t.sessions.noReport}</p>}
        marked={report && markedNote(report)}
        actions={
          props.isDm && (
            <>
              <Button variant="ghost" icon={report ? 'pencil' : 'plus'} onClick={() => setEditing({ kind: 'report', entry: report, sessionId: session.id })}>
                {report ? t.sessions.changeReport : t.sessions.writeReport}
              </Button>
              {sessionMenu(session, report)}
            </>
          )
        }
        bar={confirmation.bar(session.id)}
        former={report && <FormerNote rows={[report.handle, ...(fragments.get(report.id) ?? []).map((fragment) => fragment.handle)]} isDm={props.isDm} />}
      >
        {written.length > 0 && (
          <section>
            <h3 className="realm-section-title">
              {t.sessions.entriesTitle}
              <span>{written.length}</span>
            </h3>
            <ul className="realm-surface realm-list-rule realm-picture-rows">
              {written.map((entry) => (
                <PictureRow key={entry.id} name={entry.payload.title} detail={partyDetail(entry)} onOpen={() => openEntry(entry.id)} end={<Icon name="chevron-right" className="shrink-0 text-fg-secondary" />} />
              ))}
            </ul>
          </section>
        )}
      </JournalEntryView>
    );
  };

  const write = () => setEditing(tab === 'private' ? { kind: 'private', entry: null } : { kind: 'party', entry: null });
  const writeButton = tab !== 'sessions' && (
    <Button variant="primary" className="w-full" onClick={write}>
      {tab === 'private' ? t.newPrivate : t.newEntry}
    </Button>
  );
  const empty = tab === 'party' ? entries.length === 0 : tab === 'private' ? privateEntries.length === 0 : sessions.length === 0;
  const stage =
    tab === 'party' ? (
      <KeyEmpty
        needs="campaign"
        rows={['journal']}
        size="stage"
        art="empty-journal"
        title={t.party.emptyPage.title}
        action={(first) => (
          <Button variant="primary" onClick={write}>
            {first ? t.party.emptyPage.action : t.newEntry}
          </Button>
        )}
      >
        {t.party.emptyPage.text}
      </KeyEmpty>
    ) : tab === 'private' ? (
      <EmptyArt
        size="stage"
        art="empty-journal"
        title={t.private.emptyPage.title}
        action={
          <Button variant="primary" onClick={write}>
            {t.private.emptyPage.action}
          </Button>
        }
      >
        {t.private.emptyPage.text}
      </EmptyArt>
    ) : (
      <EmptyArt size="stage" art="empty-journal" title={t.sessions.emptyPage.title}>
        {t.sessions.emptyPage.text}
      </EmptyArt>
    );
  const tabs = <Tabs tabs={(['party', 'private', 'sessions'] as const).map((id) => ({ id, label: t.shortTabs[id] }))} value={tab} onChange={pick} label={t.tabsLabel} idPrefix="journal" className="realm-tabs--fill" />;
  const summary = document.getElementById('journal-summary');
  const chosenSession = sessions.some((session) => session.id === filter) ? filter : '';
  const readable = party.unreadable + privateUnreadable;
  const entryOpen = shown !== null && !wide;

  return (
    <MentionProvider value={mentions}>
      {summary && createPortal(tab === 'sessions' && sessions.length > 0 ? (sessions.length === 1 ? t.summary.sessionsOne : formatMessage(t.summary.sessions, { count: sessions.length })) : tab === 'private' ? t.summary.private : t.summary.party, summary)}
      {wide && !empty && tab !== 'sessions' && (
        <div className="realm-module-top">
          <div className="realm-module-search">
            <SearchField label={t.search.label} value={query} onChange={setQuery} placeholder={t.search.placeholder} clearLabel={t.search.clear} hideLabel />
          </div>
          <div>{writeButton}</div>
        </div>
      )}
      {readable > 0 && <Alert tone="warning" className="mb-6">{formatMessage(t.unreadable, { count: readable })}</Alert>}
      <div className="realm-split" data-entry-open={entryOpen} data-own-head={entryOpen || undefined}>
        <section ref={list} className="realm-split__list space-y-4" aria-label={t.listLabel}>
          {tabs}
          {tab === 'private' && (
            <p className="realm-surface flex items-center gap-3 p-4">
              <Icon name="lock" className="shrink-0 text-xl" />
              <span>
                <b className="block font-semibold">{t.private.noticeTitle}</b>
                <span className="text-2xs text-fg-secondary">{t.private.noticeText}</span>
              </span>
            </p>
          )}
          {!empty && (
            <div {...tabPanelProps('journal', tab, true)} className="space-y-4">
              {!wide && tab !== 'sessions' && (
                <SearchField label={t.search.label} value={query} onChange={setQuery} placeholder={t.search.placeholder} clearLabel={t.search.clear} hideLabel />
              )}
              {tab === 'party' && (
                <>
                  <SegmentedControl
                    label={t.filters.label}
                    value={filter}
                    onChange={setFilter}
                    options={[
                      { value: FILTER_ALL, label: t.filters.chips.all },
                      { value: FILTER_MINE, label: t.filters.chips.mine },
                      { value: FILTER_NO_SESSION, label: t.filters.chips.none },
                    ]}
                    className="realm-segmented--filter"
                  />
                  {sessions.length > 0 && (
                    <SelectField
                      label={t.filters.bySession}
                      hideLabel
                      value={chosenSession}
                      onChange={(id) => setFilter(id || FILTER_ALL)}
                      options={[{ value: '', label: t.filters.anySession }, ...sessions.map((session) => ({ value: session.id, label: formatMessage(t.filters.session, { date: shortDay(session.startedAt, props.lang) }) }))]}
                    />
                  )}
                </>
              )}
              {rows.length === 0 ? (
                <p className="text-fg-secondary">{t.party.noMatches}</p>
              ) : (
                <div className="realm-split__scroll">
                  <ul className="realm-surface realm-list-rule realm-picture-rows">
                    {rows.map((row) => (
                      <PictureRow
                        key={row.id}
                        id={row.id}
                        name={row.name}
                        detail={
                          <>
                            {row.detail}
                            {!wide && row.text && <span className="my-1 block font-serif text-lg text-fg">{excerpt(plain(row.text))}</span>}
                            {!wide && row.more && <span className="block">{row.more}</span>}
                          </>
                        }
                        current={row.id === shown}
                        onOpen={() => setOpened(row.id)}
                        end={<Icon name="chevron-right" className="shrink-0 text-fg-secondary" />}
                      />
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex justify-center">
                <Button variant="ghost" icon="download" onClick={exportJournal}>
                  {tab === 'private' ? t.export.private : t.export.party}
                </Button>
              </div>
              {tab === 'sessions' && props.isDm && <p className="text-2xs text-fg-secondary">{t.sessions.keepsEntries}</p>}
              {writeButton && !entryOpen && <ModuleNew>{writeButton}</ModuleNew>}
            </div>
          )}
        </section>
        <section ref={entryArea} className="realm-split__entry">
          {entryOpen && (
            <Button variant="ghost" size="sm" icon="arrow-left" className="realm-split__back -ml-2 mb-2" onClick={() => setOpened(null)}>
              {t.back}
            </Button>
          )}
          {!empty && view()}
          {empty && wide && stage}
        </section>
      </div>
      {empty && !wide && stage}
    </MentionProvider>
  );
}

export default function JournalApp(props: JournalAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => (
        <SheetLinkProvider records={props.records} userId={props.userId} campaignPublicId={props.campaignPublicId} dictionary={dictionary}>
          <Journal {...props} identity={identity} dictionary={dictionary} />
        </SheetLinkProvider>
      )}
    </IdentityGate>
  );
}
