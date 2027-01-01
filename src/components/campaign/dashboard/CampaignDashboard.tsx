/**
 * Campaign dashboard (plan documentation/20261211_plan_campaign_dashboard_modules.md,
 * section 2): prioritised, not complete, and every row leads somewhere.
 *
 * - "Needs you": open items with direct answers where the browser can give
 *   them (party requests, experience requests) and a link to the details
 *   otherwise (approvals, proposals). Hidden while nothing is open.
 * - "Since your last visit": log entries after the member was last online
 *   (every campaign page counts, see the presence heartbeat in
 *   CampaignWorkspaceLayout), without their own actions, bundled per
 *   character and category; on the first visit the newest entries. Rows are
 *   marked read one by one (their symbol is the button; opening a row marks it
 *   too) or all at once; the zone is hidden while nothing is unread. With the codex
 *   on, a row above them names the wiki entries that are new for the member
 *   (wiki/reads.ts).
 *
 * - Who is ready for the session (S7, plan 20261215_plan_session_one_feedback.md;
 *   computed by `sessionReadiness`, lib/campaign/readiness.ts) is found out
 *   here and shown with each character of the group (overviewPeople.ts,
 *   CampaignCharacters.tsx); what a player still has to do opens here
 *   (ReadinessReasons.tsx).
 *
 * Names are decrypted in the browser; the server sees ids only.
 */
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import { later } from '../../base/Later';
import Parchment from '../../base/Parchment';
import { KeptArea, PlaceholderRows } from '../../base/Placeholder';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/dashboards';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/logs';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { campaignCharacterPath, campaignProposalPath, characterPath, PROPOSAL_HASH } from '../../../lib/characters/paths';
import { playersUnread } from '../../../lib/campaign/playersUnread';
import { openCharacterCards, type CardSummary } from '../../../lib/campaign/characterCards';
import { attentionCount, groupLogEntries, logGroupTarget, type LogGroup, type TargetContext } from '../../../lib/campaign/dashboard';
import { campaignLogsPath } from '../../../lib/campaign/paths';
import { DEFAULT_LOG_FILTER, loadLogPage, logReader, logText, type LogCategory, type LogEntry } from '../../../lib/campaign/logs';
import type { AttentionCharacter, CampaignAttention } from '../../../lib/campaign/players';
import { sessionReadiness, type PlayerReadiness } from '../../../lib/campaign/readiness';
import { dashboardError, dashboardUrl, fetchAttention, tellWaiting } from '../../../lib/campaign/attention';
import { AlreadyDecidedError } from '../../../lib/campaign/alreadyDecided';
import { acceptPartyRequest, declinePartyRequest } from '../../../lib/campaign/parties';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { openRequests, type OpenRequest } from '../../../lib/campaign/advancements';
import { answerAdvancement as decideAdvancement } from '../../../lib/campaign/answerAdvancement';
import { loadAdvancementRequests, loadLedger, type OpenLedger } from '../../../lib/campaign/advancementStore';
import { countsAtOnce, type CampaignCharacterRules } from '../../../lib/campaign/rules';
import { LevelUnknownError } from '../../../lib/campaign/trustedEntries';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { avatarsOf, facesOf, setOverviewPeople } from '../../../lib/campaign/overviewPeople';
import { dayTime } from '../../../lib/ui/dayTime';
import { formatMessage } from '../../../lib/ui/format';
import { needsYou, onNeedsYou } from '../../../lib/ui/needsYou';
import { showToast } from '../../../lib/ui/toast';
import { usePartyData } from '../workspace/usePartyData';
import { fetchWikiReads, markWikiRead, newWikiEntries } from '../../../lib/wiki/reads';
import { useLogNpcNames, useLogTitles } from '../logs/useLogTitles';
import { useEncounterTitles } from '../../encounters/useEncounterTitles';
import { campaignPath, itemRequestsPath } from '../../../lib/campaign/invites';
import { fetchWire } from '../../../lib/api/client';
import { arr, looseObject, nullable, raw, str } from '../../../lib/api/wire';
import AttentionRow from './AttentionRow';
import OverviewZone from './OverviewZone';
import { PLACE } from './overviewPlaces';
import { mayUse } from '../../../lib/crypto/formerMembers';
import '../../../styles/dashboard.css';

const RequestAnswer = later(() => import('./RequestAnswer'));
const ReadinessReasons = later(() => import('./ReadinessReasons'));
const FormerLedger = later(() => import('../former/FormerLedger'));

interface CampaignDashboardProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  isDm: boolean;
  advancement: Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>;
  /** Codex module on: show new wiki entries */
  codex: boolean;
  /** Encounters module on: encounter rows lead to the encounters page */
  encounters: boolean;
  members: CampaignPlayer[];
  /** Every character of the campaign (sections as RLS allows) */
  records: CampaignCharacterRecord[];
}

const OwnNeeds = later(() => import('./OwnNeeds'));

const ATTENTION_TABLES = ['campaigns', 'campaign_party_members', 'characters', 'character_approvals', 'character_proposals', 'campaign_messages', 'campaign_content', 'campaign_inventory_entries'] as const;
const LOG_TABLES = ['campaign_logs'] as const;
/** Titles of new wiki entries named in the dashboard row */
const WIKI_TITLES_SHOWN = 3;
/** Groups shown before "Show all in the log" */
const GROUPS_SHOWN = 5;

/** What went wrong has a symbol of its own, everything else the one of its area: a "warning" of the log only waits for a look */
const FAILED_ICON = { icon: 'alert-circle', tone: 'text-danger' } as const;
const CATEGORY_ICON: Record<LogCategory, IconName> = {
  character: 'user',
  approval: 'shield-check',
  proposal: 'pencil',
  advancement: 'level-up',
  membership: 'user-check',
  party: 'flag',
  inventory: 'package',
  npc: 'users',
  wiki: 'area-codex',
  encounter: 'area-encounters',
  journal: 'area-journal',
  item: 'area-documents',
  quest: 'area-quests',
  shop: 'area-shops',
};

/** Online markers move on without a reload */
const READINESS_TICK_MS = 30 * 1000;

/** Records the visit once per page load; the answer is the start of the window and the entries read after it */
function markVisit(campaignId: string): Promise<{ since: string | null; readIds: string[] }> {
  return fetchWire(dashboardUrl(campaignId), { method: 'POST' }, looseObject({ since: nullable(str), readIds: arr(str) }), dashboardError('visit'), { requireSuccess: true });
}

/** Marks log entries read, or with `all` everything up to now */
async function markLogsRead(campaignId: string, change: { logIds: string[] } | { all: true }): Promise<void> {
  // keepalive: survives the navigation when a row is opened
  await fetchWire(dashboardUrl(campaignId), { method: 'PATCH', keepalive: true, body: JSON.stringify(change) }, raw, dashboardError('read'), { requireSuccess: true });
}

type ZoneName = 'attention' | 'since';
const zoneArea = (campaignPublicId: string, zone: ZoneName) => `campaign:${campaignPublicId}:${zone}`;

/** What stands in a zone's place while it loads: its heading over grey bars */
function zonePlaceholder(zone: ZoneName, dictionary: TranslationDictionary): ReactNode {
  const t = dictionary.campaignDashboard;
  if (zone === 'attention') {
    return (
      <Parchment>
        <OverviewZone title={t.attention.heading}>
          <PlaceholderRows count={3} className="h-14" />
        </OverviewZone>
      </Parchment>
    );
  }
  return (
    <OverviewZone title={t.since.heading}>
      <PlaceholderRows count={GROUPS_SHOWN} className="h-14" />
    </OverviewZone>
  );
}

/**
 * A zone in its place: placeholder while loading, nothing when there is
 * nothing to show. Whether something is open is known only afterwards, so
 * "Needs you" keeps its place only when it was there on the last visit;
 * `KeptArea` knows that height.
 */
function DashboardZone({ props, zone, dictionary, ready, children }: { props: CampaignDashboardProps; zone: ZoneName; dictionary: TranslationDictionary; ready: boolean; children: ReactNode }) {
  return (
    <KeptArea area={zoneArea(props.campaignPublicId, zone)} ready={ready} expected={zone !== 'attention'} className={zone === 'attention' ? PLACE.needs : PLACE.since} placeholder={zonePlaceholder(zone, dictionary)}>
      {children}
    </KeptArea>
  );
}

/** All zones while the keys are looked up; the server renders it too */
function DashboardPlaceholder({ props, dictionary }: { props: CampaignDashboardProps; dictionary: TranslationDictionary }) {
  return (['attention', 'since'] as const).map((zone) => (
    <DashboardZone key={zone} props={props} zone={zone} dictionary={dictionary} ready={false}>
      {null}
    </DashboardZone>
  ));
}

/** A line of the latest changes: its symbol marks it as read, the rest opens what changed */
function NewsRow({ icon, tone, href, meta, readLabel, onRead, onOpen, children }: { icon: IconName; tone?: string; href: string; meta: string; readLabel: string; onRead: () => void; onOpen?: () => void; children: ReactNode }) {
  return (
    <li>
      <button type="button" className="realm-dashboard-item__read" aria-label={readLabel} title={readLabel} onClick={onRead}>
        <Icon name={icon} className={`realm-dashboard-item__icon ${tone ?? ''}`} />
        <Icon name="check" className="realm-dashboard-item__check" />
      </button>
      <a href={href} className="realm-picture-rows__link" onClick={onOpen}>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words">{children}</span>
          <span className="block truncate text-2xs text-fg-muted">{meta}</span>
        </span>
        <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
      </a>
    </li>
  );
}

function DashboardView({ identity, dictionary, ...props }: CampaignDashboardProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.campaignDashboard;
  const logT = dictionary.campaignLogs;
  const { campaignId, campaignPublicId, isDm, records } = props;

  const [cards, setCards] = useState<Map<string, CardSummary>>(new Map());
  /** Null while the cards are read */
  const [cardsRead, setCardsRead] = useState<boolean | null>(null);
  const [attention, setAttention] = useState<CampaignAttention | null>(null);
  const [sheetRules, setSheetRules] = useState('');
  const [presence, setPresence] = useState<Map<string, string> | null>(null);
  const [waiting, setWaiting] = useState<AttentionCharacter[]>([]);
  const [attentionFailed, setAttentionFailed] = useState(false);
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [logFailed, setLogFailed] = useState(false);
  const [ledger, setLedger] = useState<OpenLedger | null>(null);
  const [requests, setRequests] = useState<OpenRequest[]>([]);
  /** Experience requests are loaded (or can't be); players have none here */
  const [requestsSettled, setRequestsSettled] = useState(!isDm);
  const [busy, setBusy] = useState<string | null>(null);
  /** Player whose open points before the session are shown */
  const [reasons, setReasons] = useState<string | null>(null);
  const [attentionRun, setAttentionRun] = useState(0);
  const [logRun, setLogRun] = useState(0);
  const [wikiNews, setWikiNews] = useState<{ id: string; code: string; title: string }[]>([]);
  /** The wiki was compared with the read marks (or can't be, or is off) */
  const [wikiSettled, setWikiSettled] = useState(!props.codex);
  /** Log entries marked read after the window start */
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [wikiTitles, setWikiTitles] = useState<Map<string, string>>(new Map());
  /** Characters the server lists as unapproved that wait for nobody after all (null while checking) */
  const [stillApproved, setStillApproved] = useState<Set<string> | null>(null);
  /** DM roles: characters whose answers say more than yes to everything (null while checking) */
  const [toRead, setToRead] = useState<Set<string> | null>(null);
  const parties = usePartyData(campaignId, identity, props.lang);
  // Rolls and offers for own characters: the workspace watches them on every page (OwnRolls.tsx, OwnOffers.tsx)
  const own = useSyncExternalStore(onNeedsYou, needsYou);

  useEffect(() => {
    void openCharacterCards(campaignId, records, identity)
      .then((opened) => {
        setCards(opened);
        setCardsRead(true);
      })
      .catch((err) => {
        console.warn('[dashboard] Opening character cards failed:', err);
        setCardsRead(false);
      });
  }, [campaignId, records, identity]);

  // The visit is recorded once; live updates reuse the same window
  useEffect(() => {
    markVisit(campaignId)
      .then((visit) => {
        setReadIds(new Set(visit.readIds));
        setSince(visit.since);
      })
      .catch((err) => {
        console.warn('[dashboard] Recording the visit failed:', err);
        setSince(null);
      });
  }, [campaignId]);

  useEffect(() => {
    let active = true;
    fetchAttention(campaignId)
      .then((result) => {
        if (!active) return;
        setAttention(result.attention);
        setSheetRules(result.rules);
        setPresence(isDm ? new Map(result.presence.map((row) => [row.userId, row.seenAt])) : null);
        setWaiting(result.waiting);
        setAttentionFailed(false);
      })
      .catch((err) => {
        console.error('[dashboard] Loading open items failed:', err);
        if (active) setAttentionFailed(true);
      });
    if (isDm) {
      void (async () => {
        const keys = await ensureCampaignKeys(campaignId, identity);
        const [loaded, open] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys, identity)]);
        if (!active) return;
        setLedger(loaded);
        setRequests(open);
      })()
        .catch((err) => console.warn('[dashboard] Loading experience requests failed:', err))
        .finally(() => active && setRequestsSettled(true));
    }
    return () => {
      active = false;
    };
  }, [campaignId, identity, isDm, attentionRun]);

  useEffect(() => {
    if (since === undefined) return;
    let active = true;
    loadLogPage(campaignId, identity, DEFAULT_LOG_FILTER, 0, since)
      .then((page) => {
        if (!active) return;
        setEntries(page.entries);
        setPeople(page.people);
        setLogFailed(false);
      })
      .catch((err) => {
        console.error('[dashboard] Loading the log failed:', err);
        if (active) setLogFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, since, logRun]);

  // New wiki entries: decrypted here like in the codex, compared with the member's read marks
  useEffect(() => {
    if (!props.codex) return;
    let active = true;
    void (async () => {
      // What opens the wiki is large, and the page stands without it
      const [{ loadWiki }, { wikiTitlesOf }, keys] = await Promise.all([import('../../../lib/wiki/store'), import('../../../lib/wiki/titles'), ensureCampaignKeys(campaignId, identity)]);
      const [wiki, reads] = await Promise.all([loadWiki(campaignId, keys, identity), fetchWikiReads(campaignId)]);
      if (!active) return;
      const ids = newWikiEntries(wiki.items, wiki.comments, reads, props.userId);
      setWikiTitles(wikiTitlesOf(wiki));
      setWikiNews(
        wiki.items
          .filter((item) => ids.has(item.id))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((item) => ({ id: item.id, code: item.code, title: item.payload.title })),
      );
    })()
      .catch((err) => console.warn('[dashboard] Loading new wiki entries failed:', err))
      .finally(() => active && setWikiSettled(true));
    return () => {
      active = false;
    };
  }, [campaignId, identity, props.codex, props.userId, attentionRun]);

  // The server only knows which sheets have no approval of exactly their revision;
  // which of them wait for a DM role is decided here (settledSheets.ts)
  useEffect(() => {
    if (!attention) return;
    let active = true;
    void (async () => {
      const ids = new Set([...attention.unapproved, ...waiting].map((item) => item.characterId));
      if (ids.size === 0) return new Set<string>();
      const [keys, { settledCharacters }] = await Promise.all([ensureCampaignKeys(campaignId, identity), import('../../../lib/characters/settledSheets')]);
      return settledCharacters(campaignId, records.filter((record) => ids.has(record.id)), keys, identity);
    })()
      .then((held) => {
        if (!active) return;
        setStillApproved(held);
        // The server can't judge the sheets for the menu's badge; here they are counted
        if (isDm) tellWaiting(campaignId, { attention, rules: sheetRules }, attention.unapproved.filter((item) => !held.has(item.characterId)).length);
      })
      .catch((err) => {
        console.warn('[dashboard] Checking approvals failed:', err);
        if (active) setStillApproved(new Set());
      });
    return () => {
      active = false;
    };
  }, [attention, sheetRules, waiting, campaignId, identity, records, isDm]);

  // Only a browser with the keys can tell answers worth reading from a plain yes, which the latest changes name anyway
  useEffect(() => {
    if (!attention) return;
    let active = true;
    const ids = isDm ? attention.proposals.map((item) => item.characterId) : [];
    void (async () => {
      if (ids.length === 0) return new Set<string>();
      const [keys, { answersToRead }] = await Promise.all([ensureCampaignKeys(campaignId, identity), import('../../../lib/characters/proposals')]);
      return answersToRead(campaignId, ids, keys);
    })()
      .then((left) => active && setToRead(left))
      .catch((err) => {
        console.warn('[dashboard] Checking answers to proposals failed:', err);
        if (active) setToRead(new Set(ids));
      });
    return () => {
      active = false;
    };
  }, [attention, campaignId, identity, isDm]);

  // Who is there isn't broadcast: DM roles ask again while the dashboard is in front, and at once when it comes back
  useEffect(() => {
    if (!isDm) return;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      fetchAttention(campaignId)
        .then((result) => setPresence(new Map(result.presence.map((row) => [row.userId, row.seenAt]))))
        .catch((err) => console.warn('[dashboard] Refreshing who is online failed:', err));
    };
    const timer = window.setInterval(ask, READINESS_TICK_MS);
    document.addEventListener('visibilitychange', ask);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [campaignId, isDm]);

  useRealtime(campaignId, ATTENTION_TABLES, () => setAttentionRun((count) => count + 1), { throttleMs: 1000 });
  useRealtime(campaignId, LOG_TABLES, () => setLogRun((count) => count + 1), { throttleMs: 1000 });

  const encounterTitles = useEncounterTitles(campaignId, identity, (entries ?? []).some((entry) => entry.encounterId !== null));
  const { questTitles, shopNames } = useLogTitles(campaignId, identity, entries);

  const owners = useMemo(() => new Map(records.map((record) => [record.id, record.owner.id])), [records]);
  const npcNames = useLogNpcNames(campaignId, identity, entries, owners);
  const target: TargetContext = useMemo(
    () => ({
      campaignPublicId,
      isDm,
      characterPublicIds: new Map(records.map((record) => [record.id, record.publicId])),
      ownCharacterIds: new Set(records.filter((record) => record.owner.id === props.userId).map((record) => record.id)),
      codex: props.codex,
      encounters: props.encounters,
    }),
    [campaignPublicId, isDm, records, props.userId, props.codex, props.encounters],
  );

  // Who is ready waits for the approval check like the "Needs you" rows; the group shows it with each character
  const { members } = props;
  const readiness = useMemo<PlayerReadiness[] | null>(
    () =>
      attention && stillApproved
        ? sessionReadiness({
            members,
            records,
            unapproved: new Set([...attention.unapproved, ...waiting].map((item) => item.characterId).filter((id) => !stillApproved.has(id))),
            presence,
            dmView: isDm,
          })
        : null,
    [attention, stillApproved, waiting, presence, members, records, isDm],
  );
  const faces = useMemo(() => facesOf(records, cards), [records, cards]);
  const avatars = useMemo(() => avatarsOf(members), [members]);
  useEffect(() => setOverviewPeople({ readiness, faces, avatars, showReasons: setReasons }), [readiness, faces, avatars]);

  const characterName = (id: string) => cards.get(id)?.name ?? logT.unknownCharacter;
  const partyName = (id: string) => {
    const party = parties.parties.find((entry) => entry.id === id);
    return party ? parties.nameOf(party.name) : t.unknownParty;
  };
  const when = (iso: string) => dayTime(props.lang, iso);

  // What counts without an answer asks for none; the DM pages take it over (TrustedEntriesAutomat)
  const advancement = ledger && !ledger.unreadable ? openRequests(ledger.ledger, requests, owners).filter((entry) => !countsAtOnce(props.advancement, entry.request)) : [];

  /** Runs an answer with a busy marker on its row and a toast on failure */
  const answer = async (key: string, work: () => Promise<void>, done: string) => {
    setBusy(key);
    try {
      await work();
      showToast(done);
      setAttentionRun((count) => count + 1);
    } catch (err) {
      if (err instanceof AlreadyDecidedError) {
        showToast(dictionary.ui.alreadyDecided, 'info');
        setAttentionRun((count) => count + 1);
        return;
      }
      console.error('[dashboard] Answering failed:', err);
      if (err instanceof LevelUnknownError) showToast(t.levelUnknown, 'warning');
      else showToast(t.answerFailed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  const answerAdvancement = (request: OpenRequest, accepted: boolean) =>
    answer(
      request.id,
      async () => {
        if (!ledger) return;
        const keys = await ensureCampaignKeys(campaignId, identity);
        setLedger(await decideAdvancement({ campaignId, identity, keys, ledger }, request, accepted, cards.get(request.request.characterId)?.level));
      },
      accepted ? t.accepted : t.declined,
    );

  // Rows the browser checks wait for that, so none flashes up for nothing; without the characters it can't be made
  const open: CampaignAttention | null = attention && {
    ...attention,
    unapproved: stillApproved && !playersUnread() ? attention.unapproved.filter((item) => !stillApproved.has(item.characterId)) : [],
    proposals: isDm ? attention.proposals.filter((item) => toRead?.has(item.characterId)) : attention.proposals,
  };
  const total = (open ? attentionCount(open, advancement.length) : 0) + own.length;

  const cardNames = new Map([...npcNames, ...[...cards].flatMap(([id, card]) => (card.name ? [[id, card.name] as const] : []))]);
  const reader = logReader(props.userId, isDm, records);
  const groupText = (group: LogGroup) => {
    const entry = group.entries[0];
    const text = logText(entry, logT, { people, characters: cardNames, wikiTitles, questTitles, shopNames, encounterTitles }, reader);
    return group.entries.length > 1 ? formatMessage(t.since.titlesMore, { titles: text, count: group.entries.length - 1 }) : text;
  };

  // Own actions are no news; entries marked read stay hidden
  const unread = entries ? entries.filter((entry) => entry.actorId !== props.userId && !readIds.has(entry.id)) : [];
  const groups = groupLogEntries(unread);
  const showSince = logFailed || (entries !== null && (groups.length > 0 || wikiNews.length > 0));

  const markGroupRead = (group: LogGroup) => {
    const ids = group.entries.map((entry) => entry.id);
    setReadIds((current) => new Set([...current, ...ids]));
    markLogsRead(campaignId, { logIds: ids }).catch((err) => {
      console.error('[dashboard] Marking entries read failed:', err);
      showToast(t.since.markFailed, 'danger');
      setReadIds((current) => new Set([...current].filter((id) => !ids.includes(id))));
    });
  };

  const markWikiNewsRead = async () => {
    const news = wikiNews;
    setWikiNews([]);
    await Promise.all(news.map((entry) => markWikiRead(campaignId, entry.id)));
  };

  const markAllRead = () =>
    void answer(
      'read-all',
      async () => {
        await Promise.all([markLogsRead(campaignId, { all: true }), markWikiNewsRead()]);
        setReadIds(new Set());
        setEntries([]);
        setSince(new Date().toISOString());
      },
      t.since.allRead,
    );
  const logsHref = campaignLogsPath(campaignPublicId);
  const codexHref = `${campaignPath(campaignPublicId)}/codex`;
  const shownTitles = wikiNews.slice(0, WIKI_TITLES_SHOWN).map((entry) => entry.title).join(', ');
  const wikiNewsTitles = wikiNews.length > WIKI_TITLES_SHOWN ? formatMessage(t.since.titlesMore, { titles: shownTitles, count: wikiNews.length - WIKI_TITLES_SHOWN }) : shownTitles;

  const unconfirmedLedger = ledger?.handle && !mayUse(ledger.handle) ? ledger : null;
  const showAttention = attentionFailed || total > 0 || unconfirmedLedger !== null;
  const checked = attentionFailed || (attention !== null && stillApproved !== null && toRead !== null);
  const zone = { props, dictionary };
  const answering = { cards, cardsRead, records, disabled: busy !== null, dictionary };

  const reasonsOf = readiness?.find((line) => line.userId === reasons && !line.ready);
  const reviewed = records.find((record) => record.id === reasonsOf?.character?.id);

  return (
    <>
      {/* Shown only while something is open (or loading it failed) */}
      <DashboardZone {...zone} zone="attention" ready={checked && requestsSettled}>
        {showAttention && (
        <Parchment seal>
        <OverviewZone title={t.attention.heading}>
          {attentionFailed && <Alert tone="danger">{t.loadFailed}</Alert>}
          {unconfirmedLedger && <FormerLedger ledger={unconfirmedLedger} nameOf={characterName} />}
          {own.length > 0 && <OwnNeeds rows={own} />}
          {open && total > own.length && (
            <ul className="realm-list-rule">
              {open.partyRequests.map((request) => {
                const key = `${request.partyId}:${request.characterId}`;
                return (
                  <AttentionRow
                    key={key}
                    text={formatMessage(t.attention.partyRequest, { character: characterName(request.characterId), party: partyName(request.partyId) })}
                    meta={when(request.createdAt)}
                  >
                    <RequestAnswer
                      {...answering}
                      characterId={request.characterId}
                      busy={busy === key}
                      onAccept={() => void answer(key, () => acceptPartyRequest(campaignId, request.partyId, request.characterId), t.accepted)}
                      onDecline={() => void answer(key, () => declinePartyRequest(campaignId, request.partyId, request.characterId), t.declined)}
                    />
                  </AttentionRow>
                );
              })}
              {advancement.map((request) => (
                <AttentionRow
                  key={request.id}
                  text={formatMessage(request.request.kind === 'xp' ? t.attention.xpRequest : t.attention.levelRequest, {
                    character: characterName(request.request.characterId),
                    amount: request.request.amount,
                  })}
                  meta={[request.request.reason, when(request.createdAt)].filter(Boolean).join(' · ')}
                >
                  <RequestAnswer
                    {...answering}
                    characterId={request.request.characterId}
                    busy={busy === request.id}
                    onAccept={() => void answerAdvancement(request, true)}
                    onDecline={() => void answerAdvancement(request, false)}
                  />
                </AttentionRow>
              ))}
              {open.itemRequests.map((item) => (
                <AttentionRow
                  key={`item:${item.characterId}:${item.createdAt}`}
                  text={formatMessage(t.attention.itemRequest, { character: characterName(item.characterId) })}
                  meta={when(item.createdAt)}
                  href={itemRequestsPath(campaignPublicId)}
                  linkLabel={t.review}
                />
              ))}
              {open.unapproved.map((item) => (
                <AttentionRow
                  key={`review:${item.characterId}`}
                  text={formatMessage(t.attention.unapproved, { character: characterName(item.characterId) })}
                  meta={when(item.at)}
                  href={campaignCharacterPath(campaignPublicId, item.publicId)}
                  linkLabel={t.review}
                />
              ))}
              {open.proposals.map((item) => (
                <AttentionRow
                  key={`proposal:${item.characterId}`}
                  text={formatMessage(isDm ? t.attention.proposalAnswered : t.attention.proposalSent, { character: characterName(item.characterId) })}
                  meta={when(item.at)}
                  href={isDm ? campaignProposalPath(campaignPublicId, item.publicId) : `${characterPath(item.publicId)}${PROPOSAL_HASH}`}
                  linkLabel={t.details}
                />
              ))}
            </ul>
          )}
        </OverviewZone>
        </Parchment>
        )}
      </DashboardZone>

      <DashboardZone {...zone} zone="since" ready={showSince || (entries !== null && wikiSettled)}>
        {showSince && (
          <OverviewZone
            title={since ? t.since.heading : t.since.headingFirst}
            acts="below"
            actions={
              <>
                <Button size="sm" variant="ghost" busy={busy === 'read-all'} disabled={busy !== null} onClick={markAllRead}>
                  {t.since.markAllRead}
                </Button>
                <a href={logsHref} className="realm-btn realm-btn--ghost realm-btn--sm">
                  {t.since.openLog}
                </a>
              </>
            }
          >
            {logFailed && <Alert tone="danger">{t.loadFailed}</Alert>}
            {(wikiNews.length > 0 || groups.length > 0) && (
              <div className="realm-surface">
                <ul className="realm-list-rule realm-picture-rows">
                  {wikiNews.length > 0 && (
                    <NewsRow
                      icon="area-codex"
                      href={wikiNews.length === 1 ? `${codexHref}?entry=${wikiNews[0].code}` : `${codexHref}?new=1`}
                      meta={wikiNewsTitles}
                      readLabel={t.since.markRead}
                      onRead={() =>
                        void markWikiNewsRead().catch((err) => {
                          console.error('[dashboard] Marking wiki entries read failed:', err);
                          showToast(t.since.markFailed, 'danger');
                        })
                      }
                    >
                      {wikiNews.length === 1 ? t.since.wikiOne : formatMessage(t.since.wikiMany, { count: wikiNews.length })}
                    </NewsRow>
                  )}
                  {groups.slice(0, GROUPS_SHOWN).map((group) => {
                    const style = group.severity === 'error' ? FAILED_ICON : null;
                    return (
                      <NewsRow
                        key={group.key}
                        icon={style?.icon ?? CATEGORY_ICON[group.category]}
                        tone={style?.tone}
                        href={logGroupTarget(group, target)}
                        meta={`${logT.categories[group.category]} · ${when(group.latest)}`}
                        readLabel={t.since.markRead}
                        onRead={() => markGroupRead(group)}
                        onOpen={() => markGroupRead(group)}
                      >
                        {groupText(group)}
                      </NewsRow>
                    );
                  })}
                </ul>
              </div>
            )}
          </OverviewZone>
        )}
      </DashboardZone>

      {reasonsOf && (
        <ReadinessReasons
          line={reasonsOf}
          name={members.find((member) => member.id === reasonsOf.userId)?.name || logT.someone}
          character={reasonsOf.character ? characterName(reasonsOf.character.id) : ''}
          reviewHref={reviewed && campaignCharacterPath(campaignPublicId, reviewed.publicId)}
          onClose={() => setReasons(null)}
          dictionary={dictionary}
        />
      )}
    </>
  );
}

export default function CampaignDashboard(props: CampaignDashboardProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity} compact placeholder={<DashboardPlaceholder props={props} dictionary={dictionary} />}>
      {(identity) => <DashboardView {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

