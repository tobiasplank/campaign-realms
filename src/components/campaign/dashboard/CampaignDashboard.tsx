/**
 * Campaign dashboard (plan documentation/20261211_plan_campaign_dashboard_modules.md,
 * section 2): prioritised, not complete, and every row leads somewhere.
 *
 * - "Needs you": open items with direct answers where the browser can give
 *   them (party requests, experience requests) and a link to the details
 *   otherwise (reviews, proposals).
 * - "Since your last visit": log entries after the previous visit, bundled
 *   per character and category; on the first visit the newest entries.
 *   With the codex on, a row above them names the wiki entries that are new
 *   for the member (wiki/reads.ts).
 *
 * Names are decrypted in the browser; the server sees ids only.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { characterPath } from '../../../lib/characters/paths';
import { openCharacterCards, type CardSummary } from '../../../lib/campaign/characterCards';
import { attentionCount, campaignLogsPath, characterReviewPath, groupLogEntries, logGroupTarget, type LogGroup, type TargetContext } from '../../../lib/campaign/dashboard';
import { DEFAULT_LOG_FILTER, loadLogPage, type LogEntry, type LogSeverity } from '../../../lib/campaign/logs';
import type { CampaignAttention } from '../../../lib/campaign/players';
import { acceptPartyRequest, leaveParty } from '../../../lib/campaign/parties';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { addLedgerEntry, entryForRequest, openRequests, rejectRequest, type OpenRequest } from '../../../lib/campaign/advancements';
import { loadAdvancementRequests, loadLedger, notifyAdvancement, updateLedger, type OpenLedger } from '../../../lib/campaign/advancementStore';
import { xpForLevel } from '../../../lib/rules/srd521/advancement';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { usePartyData } from '../workspace/CampaignParties';
import { loadWiki } from '../../../lib/wiki/store';
import { fetchWikiReads, newWikiEntries } from '../../../lib/wiki/reads';
import { wikiTitlesOf } from '../../../lib/wiki/titles';
import { useEncounterTitles } from '../../../lib/encounters/titles';
import { campaignPath } from '../../../lib/campaign/invites';

interface CampaignDashboardProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  isDm: boolean;
  /** Codex module on: show new wiki entries */
  codex: boolean;
  /** Encounters module on: encounter rows lead to the encounters page */
  encounters: boolean;
  members: CampaignPlayer[];
  /** Every character of the campaign (sections as RLS allows) */
  records: CampaignCharacterRecord[];
}


const ATTENTION_TABLES = ['campaign_party_members', 'characters', 'character_approvals', 'character_proposals', 'campaign_messages', 'campaign_content'] as const;
const LOG_TABLES = ['campaign_logs'] as const;
/** Titles of new wiki entries named in the dashboard row */
const WIKI_TITLES_SHOWN = 3;
/** Groups shown before "Show all in the log" */
const GROUPS_SHOWN = 8;

const SEVERITY_ICON: Record<LogSeverity, { icon: IconName; tone: string }> = {
  error: { icon: 'alert-circle', tone: 'text-danger' },
  warning: { icon: 'warning', tone: 'text-warning' },
  info: { icon: 'info', tone: 'text-fg-muted' },
};

async function fetchAttention(campaignId: string): Promise<CampaignAttention> {
  const response = await fetch(`/api/campaigns/${campaignId}/dashboard`, { headers: { Accept: 'application/json' } });
  const body = (await response.json().catch(() => ({}))) as { success?: boolean; attention?: CampaignAttention };
  if (!response.ok || !body.success || !body.attention) throw new Error('attention request failed');
  return body.attention;
}

/** Records the visit once per page load; the answer is the start of the window */
async function markVisit(campaignId: string): Promise<string | null> {
  const response = await fetch(`/api/campaigns/${campaignId}/dashboard`, { method: 'POST', headers: { Accept: 'application/json' } });
  const body = (await response.json().catch(() => ({}))) as { success?: boolean; since?: string | null };
  if (!response.ok || !body.success) throw new Error('visit request failed');
  return body.since ?? null;
}

function Zone({ icon, title, count, action, children }: { icon: IconName; title: string; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-serif font-bold text-heading">
          <Icon name={icon} className="text-accent" />
          {title}
          {count !== undefined && count > 0 && <span className="realm-count-badge">{count}</span>}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** One open item: text, optional details link and answer buttons */
function AttentionRow({ icon, text, meta, href, linkLabel, children }: { icon: IconName; text: ReactNode; meta?: string; href?: string; linkLabel?: string; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border border-line-subtle bg-surface-sunken p-3">
      <Icon name={icon} className="shrink-0 text-gold" />
      <div className="min-w-0 flex-1">
        {href ? (
          <a href={href} className="text-sm text-fg hover:text-accent">
            {text}
          </a>
        ) : (
          <p className="text-sm text-fg">{text}</p>
        )}
        {meta && <p className="text-2xs text-fg-muted">{meta}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {children}
        {href && linkLabel && (
          <a href={href} className="realm-btn realm-btn--ghost realm-btn--sm">
            <Icon name="arrow-right" />
            {linkLabel}
          </a>
        )}
      </div>
    </li>
  );
}

function DashboardView({ identity, dictionary, ...props }: CampaignDashboardProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.campaignDashboard;
  const logT = dictionary.campaignLogs;
  const { campaignId, campaignPublicId, isDm, records } = props;

  const [cards, setCards] = useState<Map<string, CardSummary>>(new Map());
  const [attention, setAttention] = useState<CampaignAttention | null>(null);
  const [attentionFailed, setAttentionFailed] = useState(false);
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [hasMore, setHasMore] = useState(false);
  const [logFailed, setLogFailed] = useState(false);
  const [ledger, setLedger] = useState<OpenLedger | null>(null);
  const [requests, setRequests] = useState<OpenRequest[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [attentionRun, setAttentionRun] = useState(0);
  const [logRun, setLogRun] = useState(0);
  const [wikiNews, setWikiNews] = useState<{ code: string; title: string }[]>([]);
  const [wikiTitles, setWikiTitles] = useState<Map<string, string>>(new Map());
  const parties = usePartyData(campaignId, identity, props.lang);

  useEffect(() => {
    void openCharacterCards(campaignId, records, identity)
      .then(setCards)
      .catch((err) => console.warn('[dashboard] Opening character cards failed:', err));
  }, [campaignId, records, identity]);

  // The visit is recorded once; live updates reuse the same window
  useEffect(() => {
    markVisit(campaignId)
      .then(setSince)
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
        setAttention(result);
        setAttentionFailed(false);
      })
      .catch((err) => {
        console.error('[dashboard] Loading open items failed:', err);
        if (active) setAttentionFailed(true);
      });
    if (isDm) {
      void (async () => {
        const keys = await ensureCampaignKeys(campaignId, identity);
        const [loaded, open] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys)]);
        if (!active) return;
        setLedger(loaded);
        setRequests(open);
      })().catch((err) => console.warn('[dashboard] Loading experience requests failed:', err));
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
        setHasMore(page.hasMore);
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
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [wiki, reads] = await Promise.all([loadWiki(campaignId, keys, identity), fetchWikiReads(campaignId)]);
      if (!active) return;
      const ids = newWikiEntries(wiki.items, wiki.comments, reads, props.userId);
      setWikiTitles(wikiTitlesOf(wiki));
      setWikiNews(
        wiki.items
          .filter((item) => ids.has(item.id))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((item) => ({ code: item.code, title: item.payload.title })),
      );
    })().catch((err) => console.warn('[dashboard] Loading new wiki entries failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, identity, props.codex, props.userId, attentionRun]);

  useRealtime(campaignId, ATTENTION_TABLES, () => setAttentionRun((count) => count + 1), { throttleMs: 1000 });
  useRealtime(campaignId, LOG_TABLES, () => setLogRun((count) => count + 1), { throttleMs: 1000 });

  const encounterTitles = useEncounterTitles(campaignId, identity, (entries ?? []).some((entry) => entry.encounterId !== null));

  const owners = useMemo(() => new Map(records.map((record) => [record.id, record.owner.id])), [records]);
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

  const characterName = (id: string) => cards.get(id)?.name ?? logT.unknownCharacter;
  const partyName = (id: string) => {
    const party = parties.parties.find((entry) => entry.id === id);
    return party ? parties.nameOf(party.name) : t.unknownParty;
  };
  const time = new Intl.DateTimeFormat(props.lang, { dateStyle: 'medium', timeStyle: 'short' });
  const when = (iso: string) => time.format(new Date(iso));

  const advancement = ledger && !ledger.unreadable ? openRequests(ledger.ledger, requests, owners) : [];

  /** Runs an answer with a busy marker on its row and a toast on failure */
  const answer = async (key: string, work: () => Promise<void>, done: string) => {
    setBusy(key);
    try {
      await work();
      showToast(done);
      setAttentionRun((count) => count + 1);
    } catch (err) {
      console.error('[dashboard] Answering failed:', err);
      showToast(t.answerFailed, 'danger');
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
        const startXp = (id: string) => xpForLevel(cards.get(id)?.level ?? 1);
        const next = await updateLedger(campaignId, keys, identity, ledger, (current) =>
          accepted ? addLedgerEntry(current, entryForRequest(request, uuidV7(), new Date().toISOString()), startXp) : rejectRequest(current, request.id),
        );
        setLedger(next);
        if (accepted) void notifyAdvancement(campaignId, request.request.kind === 'xp' ? 'xp_awarded' : 'level_granted', [request.request.characterId]);
      },
      accepted ? t.accepted : t.declined,
    );

  const total = attention ? attentionCount(attention, advancement.length) : 0;

  const groupText = (group: LogGroup) => {
    const entry = group.entries[0];
    const text = formatMessage(logT.events[entry.event], {
      actor: (entry.actorId && people[entry.actorId]) || logT.someone,
      member: (entry.subjectUserId && people[entry.subjectUserId]) || logT.someone,
      character: (entry.characterId && cards.get(entry.characterId)?.name) || entry.details?.character || logT.unknownCharacter,
      entry: (entry.contentId && wikiTitles.get(entry.contentId)) || logT.unknownEntry,
      encounter: (entry.encounterId && encounterTitles.get(entry.encounterId)) || logT.unknownEncounter,
    });
    return group.entries.length > 1 ? `${text} ${formatMessage(t.since.more, { count: group.entries.length - 1 })}` : text;
  };

  const groups = entries ? groupLogEntries(entries) : [];
  const logsHref = campaignLogsPath(campaignPublicId);
  const codexHref = `${campaignPath(campaignPublicId)}/codex`;
  const wikiNewsTitles =
    wikiNews.slice(0, WIKI_TITLES_SHOWN).map((entry) => entry.title).join(', ') +
    (wikiNews.length > WIKI_TITLES_SHOWN ? ` ${formatMessage(t.since.more, { count: wikiNews.length - WIKI_TITLES_SHOWN })}` : '');

  return (
    <div className="mb-6 grid gap-6">
      <Zone icon="bell" title={t.attention.heading} count={total}>
        {attentionFailed && <Alert tone="danger">{t.loadFailed}</Alert>}
        {!attention && !attentionFailed && <Icon name="loader" className="animate-spin text-accent" />}
        {attention && total === 0 && (
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <Icon name="check" className="text-success" />
            {isDm ? t.attention.emptyDm : t.attention.emptyPlayer}
          </p>
        )}
        {attention && total > 0 && (
          <ul className="space-y-2">
            {attention.partyRequests.map((request) => {
              const key = `${request.partyId}:${request.characterId}`;
              return (
                <AttentionRow
                  key={key}
                  icon="flag"
                  text={formatMessage(t.attention.partyRequest, { character: characterName(request.characterId), party: partyName(request.partyId) })}
                  meta={when(request.createdAt)}
                >
                  <Button
                    size="sm"
                    variant="primary"
                    icon="check"
                    busy={busy === key}
                    disabled={busy !== null}
                    onClick={() => void answer(key, () => acceptPartyRequest(campaignId, request.partyId, request.characterId), t.accepted)}
                  >
                    {t.accept}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="close"
                    disabled={busy !== null}
                    onClick={() => void answer(key, () => leaveParty(campaignId, request.partyId, request.characterId), t.declined)}
                  >
                    {t.decline}
                  </Button>
                </AttentionRow>
              );
            })}
            {advancement.map((request) => (
              <AttentionRow
                key={request.id}
                icon="level-up"
                text={formatMessage(request.request.kind === 'xp' ? t.attention.xpRequest : t.attention.levelRequest, {
                  character: characterName(request.request.characterId),
                  amount: request.request.amount,
                })}
                meta={[request.request.reason, when(request.createdAt)].filter(Boolean).join(' · ')}
              >
                <Button size="sm" variant="primary" icon="check" busy={busy === request.id} disabled={busy !== null} onClick={() => void answerAdvancement(request, true)}>
                  {t.accept}
                </Button>
                <Button size="sm" variant="ghost" icon="close" disabled={busy !== null} onClick={() => void answerAdvancement(request, false)}>
                  {t.decline}
                </Button>
              </AttentionRow>
            ))}
            {attention.unapproved.map((item) => (
              <AttentionRow
                key={`review:${item.characterId}`}
                icon="shield-check"
                text={formatMessage(t.attention.unapproved, { character: characterName(item.characterId) })}
                meta={when(item.at)}
                href={characterReviewPath(campaignPublicId, item.publicId)}
                linkLabel={t.review}
              />
            ))}
            {attention.proposals.map((item) => (
              <AttentionRow
                key={`proposal:${item.characterId}`}
                icon="pencil"
                text={formatMessage(isDm ? t.attention.proposalAnswered : t.attention.proposalSent, { character: characterName(item.characterId) })}
                meta={when(item.at)}
                href={isDm ? characterReviewPath(campaignPublicId, item.publicId) : characterPath(item.publicId)}
                linkLabel={t.details}
              />
            ))}
          </ul>
        )}
      </Zone>

      <Zone
        icon="clock"
        title={since ? t.since.heading : t.since.headingFirst}
        action={
          <a href={logsHref} className="realm-btn realm-btn--ghost realm-btn--sm">
            <Icon name="scroll-text" />
            {t.since.openLog}
          </a>
        }
      >
        {since && <p className="text-2xs text-fg-muted">{formatMessage(t.since.window, { time: when(since) })}</p>}
        {logFailed && <Alert tone="danger">{t.loadFailed}</Alert>}
        {entries === null && !logFailed && <Icon name="loader" className="animate-spin text-accent" />}
        {wikiNews.length > 0 && (
          <a href={wikiNews.length === 1 ? `${codexHref}?entry=${wikiNews[0].code}` : `${codexHref}?new=1`} className="realm-dashboard-row">
            <Icon name="book-open" className="shrink-0 text-accent" />
            <span className="min-w-0 flex-1 text-sm text-fg">
              {wikiNews.length === 1 ? t.since.wikiOne : formatMessage(t.since.wikiMany, { count: wikiNews.length })}
              <span className="block truncate text-xs text-fg-muted">{wikiNewsTitles}</span>
            </span>
            <span className="shrink-0 text-2xs text-fg-muted">{t.since.wikiCategory}</span>
            <Icon name="chevron-right" className="shrink-0 text-fg-faint" />
          </a>
        )}
        {entries !== null && groups.length === 0 && wikiNews.length === 0 && <p className="text-sm text-fg-muted">{since ? t.since.empty : t.since.emptyFirst}</p>}
        {groups.length > 0 && (
          <ul className="space-y-1">
            {groups.slice(0, GROUPS_SHOWN).map((group) => {
              const style = SEVERITY_ICON[group.severity];
              return (
                <li key={group.key}>
                  <a href={logGroupTarget(group, target)} className="realm-dashboard-row">
                    <Icon name={style.icon} className={`shrink-0 ${style.tone}`} />
                    <span className="min-w-0 flex-1 text-sm text-fg">{groupText(group)}</span>
                    <span className="shrink-0 text-2xs text-fg-muted">{logT.categories[group.category]}</span>
                    <time className="shrink-0 text-2xs text-fg-faint" dateTime={group.latest}>
                      {when(group.latest)}
                    </time>
                    <Icon name="chevron-right" className="shrink-0 text-fg-faint" />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
        {(groups.length > GROUPS_SHOWN || hasMore) && (
          <a href={logsHref} className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
            {t.since.showAll}
            <Icon name="arrow-right" />
          </a>
        )}
      </Zone>
    </div>
  );
}

export default function CampaignDashboard(props: CampaignDashboardProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity} compact>
      {(identity) => <DashboardView {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

