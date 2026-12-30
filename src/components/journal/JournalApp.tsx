/**
 * The campaign journal (alpha A4): party journal with comments, the
 * member's private journal and the play sessions with their reports.
 * Everything is decrypted in the browser; DM roles also delete ended
 * sessions and their reports. Who writes party entries is a campaign setting.
 */
import EmptyArt from '../base/EmptyArt';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import ConfirmButton from '../base/ConfirmButton';
import { useConfirmation } from '../base/ConfirmBar';
import { deleteSession } from '../../lib/campaign/sessionsClient';
import { isDayOnly } from '../../lib/campaign/sessionTimer';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import Tag from '../base/Tag';
import AiTag from '../campaign/assistant/AiTag';
import TextField from '../base/TextField';
import { SheetLinkProvider } from '../character/SheetLink';
import IdentityGate from '../identity/IdentityGate';
import WorldPicker, { WorldLink } from '../world/WorldPicker';
import { useWorldGraph } from '../world/useWorldGraph';
import MentionField from '../mentions/MentionField';
import { MentionProvider, MentionText, VeilProvider, useMentionDirectory, type VeilScope } from '../mentions/mentions';
import { useSecretPassages } from '../mentions/SecretPassages';
import { playersUnread } from '../../lib/campaign/playersUnread';
import type { AudienceOptions } from '../codex/AudiencePicker';
import { deleteFragments, loadFragments, passagesOf, resolveVeils, saveFragments, veilIdsOf, keepPassages, keptHints, type FragmentDraft, type OpenFragment, type VeilHints } from '../../lib/textFragments';
import { audienceLabel, DM_ONLY } from '../../lib/wiki/audience';
import { fetchWikiRecipients } from '../../lib/wiki/store';
import { loadParties } from '../../lib/campaign/parties';
import { localize } from '../../lib/srd/content';
import { replaceMentions } from '../../lib/mentions';
import { useCalendar } from '../calendar/useCalendar';
import { currentDateText } from '../calendar/CalendarPanel';
import { downloadText, exportFileName, journalMarkdown, type ExportEntry, type ExportSection } from '../../lib/journal/export';
import { worldPath } from '../../lib/world';
import type { WorldGraph } from '../../lib/world';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/identity';
import '../../i18n/parts/journal';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { characterNames } from '../../lib/campaign/characterCards';
import { ContentRequestError } from '../../lib/campaignContent/client';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { dayBreaks } from '../../lib/ui/dayDividers';
import OrnamentRule from '../base/OrnamentRule';
import { showFailure, showToast } from '../../lib/ui/toast';
import '../../styles/writing.css';
import {
  JOURNAL_LIMITS,
  authorChoices,
  authorKey,
  matchesJournalQuery,
  type JournalAuthor,
  type JournalAuthorMode,
  type JournalEntryPayload,
  type JournalPrivatePayload,
} from '../../lib/journal/entry';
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
  type OpenJournalComment,
  type OpenJournalEntry,
  type OpenPrivateEntry,
  type PartyJournal,
} from '../../lib/journal/store';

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
type Labels = TranslationDictionary['journal'];

type Editing =
  | { kind: 'party'; entry: OpenJournalEntry | null }
  | { kind: 'report'; entry: OpenJournalEntry | null; sessionId: string }
  | { kind: 'private'; entry: OpenPrivateEntry | null };

const LIVE_TABLES = ['campaign_content', 'campaign_sessions'] as const;
const NONE = '';
const FILTER_ALL = 'all';
const FILTER_MINE = 'mine';
const FILTER_NO_SESSION = 'none';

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

  // Links from mentions (#journal-entry-<id>) scroll to the entry once it is shown
  const jumped = useRef(false);
  useEffect(() => {
    if (!party || jumped.current || !window.location.hash.startsWith('#journal-entry-')) return;
    jumped.current = true;
    window.requestAnimationFrame(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' }));
  }, [party]);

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
  const sessions = useMemo(() => state?.sessions ?? [], [state]);
  const sessionLabel = useCallback(
    (sessionId: string | null) => {
      const session = sessions.find((item) => item.id === sessionId);
      return session ? formatMessage(t.entry.session, { date: dayFormat.format(new Date(session.startedAt)) }) : null;
    },
    [sessions, t, dayFormat],
  );

  const confirmation = useConfirmation(t.form.cancel);

  if (failed && !party) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!party || !state || !keys) {
    return (
      <div className="flex items-center gap-3 py-12 text-sm text-fg-muted" role="status">
        <Icon name="loader" className="animate-spin" />
        {t.loading}
      </div>
    );
  }

  const entries = party.entries.filter((entry) => entry.payload.type === 'entry');
  const reports = party.entries.filter((entry) => entry.payload.type === 'session');
  const commentsOf = (entryId: string) => party.comments.filter((comment) => comment.payload.entryId === entryId);
  const authorName = (entry: OpenJournalEntry) => {
    const author = entry.payload.author;
    if (author.kind === 'character') return names.get(author.characterId) ?? t.unknownCharacter;
    return (entry.record.creatorId && memberNames.get(entry.record.creatorId)) || entry.record.author?.name || t.unknownAuthor;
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
  // A divider with the day opens each day of entries (plan F4)
  const partyDays = dayBreaks(filteredEntries, (entry) => entry.record.createdAt, props.lang);
  const privateDays = dayBreaks(filteredPrivate, (entry) => entry.createdAt, props.lang);

  const removePrivate = async (id: string) => {
    try {
      await deletePrivateEntry(props.campaignId, id);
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
      if (filter === sessionId) setFilter(FILTER_ALL);
      showToast(t.sessions.sessionDeleted);
      await reload();
    } catch (err) {
      console.error('[journal] Deleting a session failed:', err);
      showFailure(err, t.deleteFailed);
    }
  };

  /** Kebab of a play session: its entries, and the report for DM roles */
  const sessionMenu = (session: { id: string; startedAt: string; endedAt: string | null }, report: OpenJournalEntry | null, count: number) => {
    const date = dayFormat.format(new Date(session.startedAt));
    const items: ActionMenuItem[] = [];
    if (count > 0) {
      items.push({
        id: 'entries',
        label: t.sessions.showEntries,
        icon: 'list',
        onSelect: () => {
          setFilter(session.id);
          setTab('party');
        },
      });
    }
    if (props.isDm && report) {
      items.push({ id: 'edit', label: t.sessions.editReport, icon: 'pencil', onSelect: () => setEditing({ kind: 'report', entry: report, sessionId: session.id }) });
      items.push({
        id: 'delete-report',
        label: t.sessions.deleteReport,
        icon: 'trash',
        tone: 'danger',
        onSelect: () => confirmation.ask({ key: session.id, text: formatMessage(t.sessions.deleteReportQuestion, { date }), label: t.sessions.deleteReport, run: () => removeContent(report.id) }),
      });
    }
    // A running session is ended first (cockpit); the database refuses it otherwise
    if (props.isDm && session.endedAt) {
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

  const removeContent = async (id: string) => {
    try {
      await deleteJournalContent(props.campaignId, id);
      // Its secret passages go too; a player author may not delete them, the
      // DM browsers' reconciler removes them later (deleteFragments only for DM roles)
      if (props.isDm) await deleteFragments(props.campaignId, fragments.get(id) ?? []);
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
          entry.payload.type === 'entry' ? formatMessage(t.entry.by, { name: authorName(entry) }) : '',
          entry.payload.inGameDate ? formatMessage(t.entry.inGame, { date: entry.payload.inGameDate }) : '',
          placeText(entry.payload.placeId),
          assignedName(entry) ? formatMessage(t.entry.assignedTo, { name: assignedName(entry) ?? '' }) : '',
        ].filter(Boolean),
        comments: commentsOf(entry.id).map((comment) => ({
          author: (comment.record.creatorId && memberNames.get(comment.record.creatorId)) || comment.record.author?.name || t.unknownAuthor,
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

  const filterOptions = [
    { value: FILTER_ALL, label: t.filters.all },
    { value: FILTER_MINE, label: t.filters.assignedToMe },
    { value: FILTER_NO_SESSION, label: t.filters.noSession },
    ...sessions.map((session) => ({ value: session.id, label: formatMessage(t.filters.session, { date: dayFormat.format(new Date(session.startedAt)) }) })),
  ];

  const tabs = [
    { id: 'party' as const, label: t.tabs.party, icon: 'users' as const, count: entries.length },
    { id: 'private' as const, label: t.tabs.private, icon: 'lock' as const, count: privateEntries.length },
    { id: 'sessions' as const, label: t.tabs.sessions, icon: 'clock' as const, count: sessions.length },
  ];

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

  const form = editing && (
    <EntryForm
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
      useCurrentLabel={dictionary.calendar.useCurrent}
      worldCreate={props.isDm ? { campaignId: props.campaignId, keys, identity, onCreated: world.reload } : undefined}
      sessionOptions={sessions.map((session) => ({ value: session.id, label: formatMessage(t.filters.session, { date: dayFormat.format(new Date(session.startedAt)) }) }))}
      defaultSessionId={sessions.find((session) => !session.endedAt)?.id ?? null}
      onCancel={() => setEditing(null)}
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
        if (result.kind === 'private') await savePrivateEntry(props.campaignId, result.payload, editing.kind === 'private' ? editing.entry : null, identity);
        else {
          const previous = editing.kind !== 'private' ? editing.entry : null;
          const before = previous ? (fragments.get(previous.id) ?? []) : [];
          let payload = result.payload;
          if (!props.isDm && previous) payload = keepPassages(payload, previous.payload);
          const handle = await savePartyEntry(props.campaignId, payload, previous, keys, identity);
          if (props.isDm && (result.fragments.length > 0 || before.length > 0)) {
            const recipients = await fetchWikiRecipients(props.campaignId, identity);
            const author = authorOf(previous);
            await saveFragments(props.campaignId, handle.id, payload.text, result.fragments, before, recipients, keys, identity, undefined, author ? [author] : []);
          }
        }
        showToast(t.saved);
        setEditing(null);
        await reload();
      }}
    />
  );

  return (
    <MentionProvider value={mentions}>
    <div className="space-y-6">
      {party.unreadable + privateUnreadable > 0 && <Alert tone="warning">{formatMessage(t.unreadable, { count: party.unreadable + privateUnreadable })}</Alert>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs tabs={tabs} value={tab} onChange={(next) => { setTab(next); setEditing(null); }} label={t.tabsLabel} idPrefix="journal" />
        <Button size="sm" variant="ghost" icon="download" onClick={exportJournal}>
          {tab === 'private' ? t.export.private : t.export.party}
        </Button>
      </div>

      <section {...tabPanelProps('journal', 'party', tab === 'party')} className="space-y-4">
        {tab === 'party' && (
          <>
            {entries.length > 0 && (
              <div className="flex flex-wrap items-end gap-3">
                <SearchField label={t.search.label} value={query} onChange={setQuery} placeholder={t.search.placeholder} clearLabel={t.search.clear} hideLabel className="min-w-0 flex-1" />
                <SelectField label={t.filters.label} value={filter} options={filterOptions} onChange={setFilter} className="w-full sm:w-64" />
                {!editing && (
                  <Button variant="primary" icon="plus" onClick={() => setEditing({ kind: 'party', entry: null })}>
                    {t.newEntry}
                  </Button>
                )}
              </div>
            )}
            {editing?.kind === 'party' && !editing.entry && form}
            {filteredEntries.length === 0 ? (
              entries.length === 0 ? (
                !editing && (
                  <KeyEmpty needs="campaign"
                    rows={['journal']}
                    size="stage"
                    art="empty-journal"
                    title={t.party.emptyPage.title}
                    action={(first) => (
                      <Button variant="primary" icon="pencil" onClick={() => setEditing({ kind: 'party', entry: null })}>
                        {first ? t.party.emptyPage.action : t.newEntry}
                      </Button>
                    )}
                  >
                    {t.party.emptyPage.text}
                  </KeyEmpty>
                )
              ) : <p className="text-sm text-fg-muted">{t.party.noMatches}</p>
            ) : (
              <ul className="space-y-4">
                {filteredEntries.map((entry, index) => [
                  partyDays[index] && (
                    <li key={`day-${entry.id}`}>
                      <OrnamentRule label={partyDays[index]} />
                    </li>
                  ),
                  <li key={entry.id} id={`journal-entry-${entry.id}`} className="scroll-mt-24">
                    {editing?.kind === 'party' && editing.entry?.id === entry.id ? null : (
                      <article className="space-y-3 rounded-xl border border-line realm-surface p-5">
                        <header className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="min-w-0 font-serif text-lg font-semibold text-heading">{entry.payload.title}</h3>
                            {(entry.record.creatorId === props.userId || props.isDm) && (
                              <ActionMenu
                                label={formatMessage(t.entry.actions, { entry: entry.payload.title })}
                                items={[
                                  { id: 'edit', label: t.entry.edit, icon: 'pencil', onSelect: () => setEditing({ kind: 'party', entry }) },
                                  {
                                    id: 'delete',
                                    label: t.entry.delete,
                                    icon: 'trash',
                                    tone: 'danger',
                                    onSelect: () => confirmation.ask({ key: entry.id, text: formatMessage(t.entry.deleteQuestion, { entry: entry.payload.title }), label: t.entry.delete, run: () => removeContent(entry.id) }),
                                  },
                                ]}
                              />
                            )}
                          </div>
                          <p className="flex flex-wrap gap-x-3 gap-y-1 text-2xs text-fg-muted">
                            <span>{formatMessage(t.entry.by, { name: authorName(entry) })}</span>
                            <span>{dateFormat.format(new Date(entry.record.createdAt))}</span>
                            {sessionLabel(entry.payload.sessionId) && <span>{sessionLabel(entry.payload.sessionId)}</span>}
                            {entry.payload.inGameDate && <span>{formatMessage(t.entry.inGame, { date: entry.payload.inGameDate })}</span>}
                            {entry.payload.placeId && <WorldLink graph={world.graph} id={entry.payload.placeId} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} shared />}
                            <AiTag lang={props.lang} marked={entry.payload.ai} onRemove={mayEdit(entry) ? () => removePartyAi(entry) : undefined} />
                          </p>
                          {assignedName(entry) && <Tag variant="gold">{formatMessage(t.entry.assignedTo, { name: assignedName(entry) ?? '' })}</Tag>}
                        </header>
                        {entry.payload.text && (
                          <VeilProvider value={veilScopeOf(entry)}>
                            <MentionText text={entry.payload.text} className="text-sm text-fg-secondary" />
                          </VeilProvider>
                        )}
                        {confirmation.bar(entry.id)}
                        <JournalComments
                          t={t}
                          comments={commentsOf(entry.id)}
                          userId={props.userId}
                          isDm={props.isDm}
                          memberNames={memberNames}
                          dateFormat={dateFormat}
                          onSubmit={async (text) => {
                            await saveJournalComment(props.campaignId, entry.id, text, null, keys, identity);
                            await reload();
                          }}
                          onDelete={removeContent}
                        />
                      </article>
                    )}
                    {editing?.kind === 'party' && editing.entry?.id === entry.id && form}
                  </li>,
                ])}
              </ul>
            )}
          </>
        )}
      </section>

      <section {...tabPanelProps('journal', 'private', tab === 'private')} className="space-y-4">
        {tab === 'private' && (
          <>
            <Alert tone="info">{t.private.notice}</Alert>
            {privateEntries.length > 0 && (
              <div className="flex flex-wrap items-end gap-3">
                <SearchField label={t.search.label} value={query} onChange={setQuery} placeholder={t.search.placeholder} clearLabel={t.search.clear} hideLabel className="min-w-0 flex-1" />
                {!editing && (
                  <Button variant="primary" icon="plus" onClick={() => setEditing({ kind: 'private', entry: null })}>
                    {t.newPrivate}
                  </Button>
                )}
              </div>
            )}
            {editing?.kind === 'private' && !editing.entry && form}
            {filteredPrivate.length === 0 ? (
              privateEntries.length === 0 ? (
                !editing && (
                  <EmptyArt
                    size="stage"
                    art="empty-journal"
                    title={t.private.emptyPage.title}
                    action={
                      <Button variant="primary" icon="pencil" onClick={() => setEditing({ kind: 'private', entry: null })}>
                        {t.private.emptyPage.action}
                      </Button>
                    }
                  >
                    {t.private.emptyPage.text}
                  </EmptyArt>
                )
              ) : <p className="text-sm text-fg-muted">{t.party.noMatches}</p>
            ) : (
              <ul className="space-y-4">
                {filteredPrivate.map((entry, index) => [
                  privateDays[index] && (
                    <li key={`day-${entry.id}`}>
                      <OrnamentRule label={privateDays[index]} />
                    </li>
                  ),
                  editing?.kind === 'private' && editing.entry?.id === entry.id ? (
                    <li key={entry.id}>{form}</li>
                  ) : (
                    <li key={entry.id}>
                      <article className="space-y-3 rounded-xl border border-line realm-surface p-5">
                        <header className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            {entry.payload.title ? <h3 className="min-w-0 font-serif text-lg font-semibold text-heading">{entry.payload.title}</h3> : <span />}
                            <ActionMenu
                              label={formatMessage(t.entry.actions, { entry: entry.payload.title || formatMessage(t.entry.untitled, { date: dateFormat.format(new Date(entry.createdAt)) }) })}
                              items={[
                                { id: 'edit', label: t.entry.edit, icon: 'pencil', onSelect: () => setEditing({ kind: 'private', entry }) },
                                {
                                  id: 'delete',
                                  label: t.entry.delete,
                                  icon: 'trash',
                                  tone: 'danger',
                                  onSelect: () => confirmation.ask({ key: entry.id, text: t.entry.deletePrivateQuestion, label: t.entry.delete, run: () => removePrivate(entry.id) }),
                                },
                              ]}
                            />
                          </div>
                          <p className="flex flex-wrap gap-x-3 gap-y-1 text-2xs text-fg-muted">
                            <span>{dateFormat.format(new Date(entry.createdAt))}</span>
                            {sessionLabel(entry.payload.sessionId) && <span>{sessionLabel(entry.payload.sessionId)}</span>}
                            <AiTag lang={props.lang} marked={entry.payload.ai} onRemove={() => removePrivateAi(entry)} />
                          </p>
                        </header>
                        {entry.payload.text && <MentionText text={entry.payload.text} className="text-sm text-fg-secondary" />}
                        {confirmation.bar(entry.id)}
                      </article>
                    </li>
                  ),
                ])}
              </ul>
            )}
          </>
        )}
      </section>

      <section {...tabPanelProps('journal', 'sessions', tab === 'sessions')} className="space-y-4">
        {tab === 'sessions' &&
          (sessions.length === 0 ? (
            <EmptyArt size="stage" art="empty-journal" title={t.sessions.emptyPage.title}>
              {t.sessions.emptyPage.text}
            </EmptyArt>
          ) : (
            <ol className="space-y-4">
              {sessions.map((session) => {
                const report = reports.find((entry) => entry.payload.sessionId === session.id) ?? null;
                const count = entries.filter((entry) => entry.payload.sessionId === session.id).length;
                const editingReport = editing?.kind === 'report' && editing.sessionId === session.id;
                return (
                  <li key={session.id} className="space-y-3 rounded-xl border border-line realm-surface p-5">
                    <header className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h3 className="font-serif text-lg font-semibold text-heading">{formatMessage(t.filters.session, { date: dayFormat.format(new Date(session.startedAt)) })}</h3>
                        {!session.endedAt && <Tag variant="success">{t.sessions.running}</Tag>}
                      </div>
                      {sessionMenu(session, report, count)}
                    </header>
                    <p className="flex flex-wrap gap-x-3 gap-y-1 text-2xs text-fg-muted">
                      <span>{isDayOnly(session) ? t.sessions.dayOnly : formatMessage(t.sessions.started, { time: dateFormat.format(new Date(session.startedAt)) })}</span>
                      {session.endedAt && !isDayOnly(session) && <span>{formatMessage(t.sessions.ended, { time: dateFormat.format(new Date(session.endedAt)) })}</span>}
                      <span>{formatMessage(t.sessions.entries, { count })}</span>
                    </p>
                    {editingReport ? (
                      form
                    ) : report ? (
                      <div className="space-y-2 border-l-2 border-line-gold pl-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-2xs font-semibold uppercase tracking-wider text-gold">{t.entry.sessionReport}</p>
                          <AiTag lang={props.lang} marked={report.payload.ai} onRemove={mayEdit(report) ? () => removePartyAi(report) : undefined} />
                        </div>
                        {report.payload.title && <p className="font-serif text-base font-semibold text-heading">{report.payload.title}</p>}
                        {report.payload.inGameDate && <p className="text-2xs text-fg-muted">{formatMessage(t.entry.inGame, { date: report.payload.inGameDate })}</p>}
                        {report.payload.text && (
                          <VeilProvider value={veilScopeOf(report)}>
                            <MentionText text={report.payload.text} className="text-sm text-fg-secondary" />
                          </VeilProvider>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-fg-muted">{t.sessions.noReport}</p>
                    )}
                    {props.isDm && !editingReport && !report && (
                      <Button size="sm" variant="ghost" icon="plus" onClick={() => setEditing({ kind: 'report', entry: null, sessionId: session.id })}>
                        {t.sessions.addReport}
                      </Button>
                    )}
                    {confirmation.bar(session.id)}
                  </li>
                );
              })}
            </ol>
          ))}
      </section>

    </div>
    </MentionProvider>
  );
}

// ---------------------------------------------------------------------------
// Entry form
// ---------------------------------------------------------------------------

type SaveResult = { kind: 'party'; payload: JournalEntryPayload; fragments: FragmentDraft[] } | { kind: 'private'; payload: JournalPrivatePayload };

/** Secret passages in the editor: DM roles hide parts of party entries and session reports (phase J3) */
interface EntrySecrets {
  initial: readonly OpenFragment[];
  audiences: AudienceOptions;
  /** The entry's author (not this DM) reads every passage too */
  withAuthor: boolean;
  labelOf: (audience: string, withAuthor: boolean) => string;
}

/** Veil hints of the passages the text still holds */
function hintsFor(text: string, hints: VeilHints): { veils?: VeilHints } {
  const veils = keptHints(text, hints);
  return veils ? { veils } : {};
}

function EntryForm(props: {
  t: Labels;
  editing: Editing;
  isDm: boolean;
  mode: JournalAuthorMode;
  ownCharacterIds: string[];
  names: ReadonlyMap<string, string>;
  members: JournalMember[];
  records: CampaignCharacterRecord[];
  sessionOptions: { value: string; label: string }[];
  defaultSessionId: string | null;
  world: WorldGraph | null;
  worldLabels: TranslationDictionary['world'];
  typeLabels: TranslationDictionary['codex']['types'];
  /** Current in-game date of the campaign calendar, if there is one */
  currentDate: string | null;
  useCurrentLabel: string;
  worldCreate?: Parameters<typeof WorldPicker>[0]['create'];
  secrets?: EntrySecrets;
  dictionary: TranslationDictionary;
  onCancel: () => void;
  onSave: (result: SaveResult) => Promise<void>;
}) {
  const { t, editing } = props;
  const partyEntry = editing.kind !== 'private' ? editing.entry : null;
  const privateEntry = editing.kind === 'private' ? editing.entry : null;
  const choices = authorChoices(props.mode, props.ownCharacterIds);
  const existingAuthor = partyEntry?.payload.author;
  const [title, setTitle] = useState(partyEntry?.payload.title ?? privateEntry?.payload.title ?? '');
  const [text, setText] = useState(partyEntry?.payload.text ?? privateEntry?.payload.text ?? '');
  const [author, setAuthor] = useState(existingAuthor ? authorKey(existingAuthor) : authorKey(choices[0]));
  const [sessionId, setSessionId] = useState(
    editing.kind === 'report' ? editing.sessionId : (partyEntry?.payload.sessionId ?? privateEntry?.payload.sessionId ?? (editing.entry ? null : props.defaultSessionId)) ?? NONE,
  );
  // New party entries start on the calendar's current date
  const [inGameDate, setInGameDate] = useState(partyEntry?.payload.inGameDate ?? (editing.kind !== 'private' && !editing.entry ? (props.currentDate ?? '') : ''));
  const [assignedUserId, setAssignedUserId] = useState(partyEntry?.payload.assignedUserId ?? NONE);
  const [assignedCharacterId, setAssignedCharacterId] = useState(partyEntry?.payload.assignedCharacterId ?? NONE);
  const [placeId, setPlaceId] = useState<string | null>(partyEntry?.payload.placeId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const secretConfig = props.secrets;
  const passageLabel = useMemo(() => (key: string) => secretConfig?.labelOf(key, secretConfig.withAuthor) ?? key, [secretConfig]);
  const passages = useSecretPassages({
    dictionary: props.dictionary,
    initial: secretConfig?.initial ?? [],
    initialHints: partyEntry?.payload.veils,
    audiences: secretConfig?.audiences ?? { parties: [], characters: [] },
    labelOf: passageLabel,
    text,
    setText,
    ...(secretConfig?.withAuthor ? { intro: t.secrets.intro, audienceHint: t.secrets.audienceHint } : {}),
  });
  // The author sees the DM's hidden passages of their own entry
  const hasHidden = !props.isDm && !!partyEntry && veilIdsOf(partyEntry.payload.text).length > 0;

  const authorOptions = (existingAuthor && !choices.some((choice) => authorKey(choice) === authorKey(existingAuthor)) ? [existingAuthor, ...choices] : choices).map((choice: JournalAuthor) => ({
    value: authorKey(choice),
    label: choice.kind === 'player' ? t.form.asPlayer : (props.names.get(choice.characterId) ?? t.unknownCharacter),
  }));
  const sessionOptions = [{ value: NONE, label: t.form.noSession }, ...props.sessionOptions];

  const submit = async () => {
    setError(null);
    const cleanTitle = title.trim();
    const cleanText = text.trim();
    if (editing.kind !== 'report' && !cleanTitle && !cleanText) return setError(t.form.empty);
    if (editing.kind === 'party' && !cleanTitle) return setError(t.form.empty);
    if (cleanText.length > JOURNAL_LIMITS.text || cleanTitle.length > JOURNAL_LIMITS.title) return setError(t.form.tooLong);
    const chosen = authorOptions.find((option) => option.value === author)?.value ?? 'player';
    const authorValue: JournalAuthor = chosen.startsWith('character:') ? { kind: 'character', characterId: chosen.slice('character:'.length) } : { kind: 'player' };
    setBusy(true);
    try {
      if (editing.kind === 'private') {
        await props.onSave({ kind: 'private', payload: { v: 1, title: cleanTitle, text: cleanText, sessionId: sessionId || null } });
      } else {
        await props.onSave({
          kind: 'party',
          payload: {
            v: 1,
            type: editing.kind === 'report' ? 'session' : 'entry',
            title: cleanTitle,
            text: cleanText,
            author: editing.kind === 'report' ? (partyEntry?.payload.author ?? { kind: 'player' }) : authorValue,
            sessionId: sessionId || null,
            inGameDate: inGameDate.trim(),
            assignedUserId: props.isDm ? assignedUserId || null : (partyEntry?.payload.assignedUserId ?? null),
            assignedCharacterId: props.isDm ? assignedCharacterId || null : (partyEntry?.payload.assignedCharacterId ?? null),
            ...(placeId ? { placeId } : {}),
            ...(secretConfig ? hintsFor(cleanText, passages.hints) : {}),
          },
          fragments: secretConfig ? passages.drafts : [],
        });
      }
    } catch (err) {
      setError(err instanceof ContentRequestError && err.status === 429 ? t.comments.rateLimited : t.saveFailed);
      setBusy(false);
    }
  };

  const heading = editing.kind === 'report' ? (editing.entry ? t.sessions.editReport : t.sessions.addReport) : editing.entry ? t.form.editTitle : t.form.createTitle;

  return (
    <form
      className="space-y-4 rounded-xl border border-line-accent realm-surface p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3 className="font-serif text-lg font-semibold text-heading">{heading}</h3>
      {error && <Alert tone="danger">{error}</Alert>}
      {editing.kind !== 'report' && <TextField label={t.form.title} value={title} onChange={setTitle} maxLength={JOURNAL_LIMITS.title} required={editing.kind === 'party'} />}
      {editing.kind === 'party' && (
        <WorldPicker label={t.form.place} graph={props.world} value={placeId} onChange={setPlaceId} kind="place" labels={props.worldLabels} types={props.typeLabels} create={props.worldCreate} />
      )}
      {hasHidden && <Alert tone="info">{t.secrets.authorNotice}</Alert>}
      <MentionField
        label={editing.kind === 'report' ? t.sessions.reportText : t.form.text}
        value={text}
        onChange={setText}
        maxLength={JOURNAL_LIMITS.text}
        secrets={secretConfig ? passages.secrets : undefined}
      />
      {secretConfig && passages.drawer}
      <div className="grid gap-4 sm:grid-cols-2">
        {editing.kind === 'party' && authorOptions.length > 1 && <SelectField label={t.form.author} value={author} options={authorOptions} onChange={setAuthor} />}
        {editing.kind !== 'report' && <SelectField label={t.form.session} value={sessionId} options={sessionOptions} onChange={setSessionId} />}
        {editing.kind !== 'private' && (
          <div className="space-y-1.5">
            <TextField label={t.form.inGameDate} value={inGameDate} onChange={setInGameDate} maxLength={JOURNAL_LIMITS.inGameDate} hint={t.form.inGameHint} />
            {props.currentDate && inGameDate !== props.currentDate && (
              <Button type="button" size="sm" variant="ghost" icon="calendar" onClick={() => setInGameDate(props.currentDate!.slice(0, JOURNAL_LIMITS.inGameDate))}>
                {props.useCurrentLabel}
              </Button>
            )}
          </div>
        )}
        {editing.kind === 'party' && props.isDm && (
          <>
            <SelectField
              label={t.form.assignUser}
              value={assignedUserId}
              options={[{ value: NONE, label: t.form.nobody }, ...props.members.map((member) => ({ value: member.id, label: member.name })), ...(assignedUserId !== NONE && !props.members.some((member) => member.id === assignedUserId) ? [{ value: assignedUserId, label: t.unknownAuthor }] : [])]}
              onChange={setAssignedUserId}
              hint={playersUnread() ?? undefined}
            />
            <SelectField
              label={t.form.assignCharacter}
              value={assignedCharacterId}
              options={[{ value: NONE, label: t.form.nobody }, ...props.records.map((record) => ({ value: record.id, label: props.names.get(record.id) ?? t.unknownCharacter })), ...(assignedCharacterId !== NONE && !props.records.some((record) => record.id === assignedCharacterId) ? [{ value: assignedCharacterId, label: t.unknownCharacter }] : [])]}
              onChange={setAssignedCharacterId}
              hint={playersUnread() ?? undefined}
            />
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="save" busy={busy}>
          {t.form.save}
        </Button>
        <Button variant="ghost" onClick={props.onCancel} disabled={busy}>
          {t.form.cancel}
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

function JournalComments(props: {
  t: Labels;
  comments: OpenJournalComment[];
  userId: string;
  isDm: boolean;
  memberNames: ReadonlyMap<string, string>;
  dateFormat: Intl.DateTimeFormat;
  onSubmit: (text: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const { t } = props;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await props.onSubmit(text);
      setText('');
    } catch (err) {
      setError(err instanceof ContentRequestError && err.status === 429 ? t.comments.rateLimited : t.comments.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-line-subtle pt-3">
      <h4 className="text-xs font-semibold text-fg-secondary">
        {t.comments.title} ({props.comments.length})
      </h4>
      {props.comments.length > 0 && (
        <ul className="space-y-2">
          {props.comments.map((comment) => {
            const name = (comment.record.creatorId && props.memberNames.get(comment.record.creatorId)) || comment.record.author?.name || t.unknownAuthor;
            return (
              <li key={comment.id} className="rounded-md bg-surface-sunken px-3 py-2">
                <p className="flex flex-wrap items-center gap-x-3 text-2xs text-fg-muted">
                  <span className="font-semibold text-fg-secondary">{name}</span>
                  <span>{props.dateFormat.format(new Date(comment.record.createdAt))}</span>
                  {(comment.record.creatorId === props.userId || props.isDm) && (
                    <ConfirmButton icon="trash" confirmLabel={t.comments.deleteConfirm} ariaLabel={t.comments.delete} onConfirm={() => props.onDelete(comment.id)}>
                      <span className="sr-only">{t.comments.delete}</span>
                    </ConfirmButton>
                  )}
                </p>
                <MentionText text={comment.payload.text} className="text-sm text-fg" />
              </li>
            );
          })}
        </ul>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-wrap items-end gap-2">
        <MentionField waits label={t.comments.label} value={text} onChange={setText} maxLength={JOURNAL_LIMITS.comment} compact className="min-w-0 flex-1" />
        <Button size="sm" icon="send" busy={busy} disabled={!text.trim()} onClick={() => void submit()}>
          {t.comments.submit}
        </Button>
      </div>
    </div>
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
