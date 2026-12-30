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
 *   marked read one by one (hover: the severity icon becomes a button; opening
 *   a row marks it too) or all at once; the zone is hidden while nothing is unread. With the codex
 *   on, a row above them names the wiki entries that are new for the member
 *   (wiki/reads.ts).
 *
 * - "Ready for the session" (S7, plan 20261215_plan_session_one_feedback.md):
 *   DM roles see one line per player (character complete, approved, play
 *   state shared, online) with the fix for every problem; players see their
 *   own line. Computed by `sessionReadiness` (lib/campaign/readiness.ts).
 *
 * Names are decrypted in the browser; the server sees ids only.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import { later } from '../../base/Later';
import { KeptArea, PlaceholderBar, PlaceholderRows } from '../../base/Placeholder';
import UserAvatar from '../../base/UserAvatar';
import { usePortraitUrl } from '../../character/usePortraitUrl';
import { portraitArt } from '../../../lib/art';
import { artPicturePath } from '../../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../../lib/srd/useSrdPicture';
import type { PortraitRef } from '../../../lib/rules/srd521/parse';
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
import { campaignCharacterPath, campaignProposalPath, characterEditPath, characterPath } from '../../../lib/characters/paths';
import { playersUnread } from '../../../lib/campaign/playersUnread';
import { openCharacterCards, type CardSummary } from '../../../lib/campaign/characterCards';
import { attentionCount, groupLogEntries, logGroupTarget, type LogGroup, type TargetContext } from '../../../lib/campaign/dashboard';
import { campaignLogsPath } from '../../../lib/campaign/paths';
import { DEFAULT_LOG_FILTER, loadLogPage, logReader, logText, type LogEntry, type LogSeverity } from '../../../lib/campaign/logs';
import type { AttentionCharacter, CampaignAttention } from '../../../lib/campaign/players';
import { sessionReadiness, type PlayerReadiness } from '../../../lib/campaign/readiness';
import { AlreadyDecidedError } from '../../../lib/campaign/alreadyDecided';
import { acceptPartyRequest, declinePartyRequest } from '../../../lib/campaign/parties';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { openRequests, type OpenRequest } from '../../../lib/campaign/advancements';
import { answerAdvancement as decideAdvancement } from '../../../lib/campaign/answerAdvancement';
import { loadAdvancementRequests, loadLedger, type OpenLedger } from '../../../lib/campaign/advancementStore';
import { countsAtOnce, type CampaignCharacterRules } from '../../../lib/campaign/rules';
import { LevelUnknownError } from '../../../lib/campaign/trustedEntries';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { usePartyData } from '../workspace/usePartyData';
import { fetchWikiReads, markWikiRead, newWikiEntries } from '../../../lib/wiki/reads';
import { useLogNpcNames, useLogTitles } from '../logs/useLogTitles';
import { useEncounterTitles } from '../../encounters/useEncounterTitles';
import { campaignPath, textBoardPath } from '../../../lib/campaign/invites';
import { fetchWire, type ErrorFactory } from '../../../lib/api/client';
import { arr, looseObject, nullable, obj, raw, str, type Parser } from '../../../lib/api/wire';
import '../../../styles/campaign.css';
import '../../../styles/dashboard.css';

const RequestAnswer = later(() => import('./RequestAnswer'));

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


const ATTENTION_TABLES = ['campaign_party_members', 'characters', 'character_approvals', 'character_proposals', 'campaign_messages', 'campaign_content', 'campaign_inventory_entries'] as const;
const LOG_TABLES = ['campaign_logs'] as const;
/** Titles of new wiki entries named in the dashboard row */
const WIKI_TITLES_SHOWN = 3;
/** Without a zone there is no block at all, so the spacing below the banner stays even */
const ZONES_CLASS = 'mb-6 grid grid-cols-1 gap-6 empty:hidden';
/** Groups shown before "Show all in the log" */
const GROUPS_SHOWN = 8;

const SEVERITY_ICON: Record<LogSeverity, { icon: IconName; tone: string }> = {
  error: { icon: 'alert-circle', tone: 'text-danger' },
  warning: { icon: 'warning', tone: 'text-warning' },
  info: { icon: 'info', tone: 'text-fg-muted' },
};

const dashboardError = (what: string): ErrorFactory => (status) => new Error(`${what} request failed (${status})`);
const dashboardUrl = (campaignId: string) => `/api/campaigns/${campaignId}/dashboard`;

const attentionCharacterWire = obj({ characterId: str, publicId: str, at: str });
const attentionWire: Parser<CampaignAttention> = obj({
  partyRequests: arr(obj({ partyId: str, characterId: str, createdAt: str })),
  itemRequests: arr(obj({ characterId: str, createdAt: str })),
  unapproved: arr(attentionCharacterWire),
  proposals: arr(attentionCharacterWire),
});

interface DashboardState {
  attention: CampaignAttention;
  /** DM roles: last heartbeat per member */
  presence: { userId: string; seenAt: string }[];
  /** Players: own completed characters without an approval of the current sheet */
  waiting: AttentionCharacter[];
}

const dashboardStateWire: Parser<DashboardState> = looseObject({
  attention: attentionWire,
  presence: arr(obj({ userId: str, seenAt: str })),
  waiting: arr(attentionCharacterWire),
});

function fetchAttention(campaignId: string): Promise<DashboardState> {
  return fetchWire(dashboardUrl(campaignId), undefined, dashboardStateWire, dashboardError('attention'), { requireSuccess: true });
}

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

function Zone({ icon, title, drawing, count, action, children }: { icon: IconName; title: string; /** Version of the small frame's drawing, so neighbours differ */ drawing: 1 | 2 | 3; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="realm-frame realm-frame--standard p-5 space-y-4" data-drawing={drawing}>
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

/** Text of a news row with its category and time: beside it, on phones below it, so the text keeps the row's width */
function NewsText({ meta, time, children }: { meta: string; time?: ReactNode; children: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
      <span className="min-w-0 text-sm text-fg sm:flex-1">{children}</span>
      <span className="flex shrink-0 flex-wrap gap-x-3 text-2xs text-fg-muted">
        <span>{meta}</span>
        {time}
      </span>
    </span>
  );
}

type ZoneName = 'attention' | 'readiness' | 'since';
const zoneArea = (campaignPublicId: string, zone: ZoneName) => `campaign:${campaignPublicId}:${zone}`;

/** A zone's frame and heading with grey bars; fills the height the zone had on the last visit */
function ZonePlaceholder({ icon, title, drawing, children }: { icon: IconName; title: string; drawing: 1 | 2 | 3; children: ReactNode }) {
  return (
    <section className="realm-frame realm-frame--standard h-full p-5" data-drawing={drawing}>
      <div className="h-full space-y-4 overflow-hidden">
        <h3 className="flex items-center gap-2 font-serif font-bold text-heading">
          <Icon name={icon} className="text-accent" />
          {title}
        </h3>
        {children}
      </div>
    </section>
  );
}

/**
 * What stands in a zone's place while it loads. Whether something is open is
 * known only afterwards, so "Needs you" keeps its place only when it was
 * there on the last visit; `KeptArea` knows that height.
 */
function zonePlaceholder(zone: ZoneName, dictionary: TranslationDictionary, players: number | null): ReactNode {
  const t = dictionary.campaignDashboard;
  if (zone === 'attention') {
    return (
      <ZonePlaceholder icon="bell" title={t.attention.heading} drawing={1}>
        <PlaceholderRows count={3} className="h-14" />
      </ZonePlaceholder>
    );
  }
  if (zone === 'since') {
    return (
      <ZonePlaceholder icon="clock" title={t.since.heading} drawing={2}>
        <PlaceholderRows count={GROUPS_SHOWN} />
      </ZonePlaceholder>
    );
  }
  return (
    <ZonePlaceholder icon="swords" title={t.readiness.heading} drawing={3}>
      {players !== null && (
        <div className="flex flex-wrap gap-x-4 gap-y-3" aria-hidden="true">
          {Array.from({ length: players }, (_, index) => (
            <div key={index} className="flex h-24 w-24 flex-col items-center gap-2 p-1.5">
              <PlaceholderBar className="realm-placeholder--round size-12" />
              <PlaceholderBar className="h-2.5 w-3/4" />
            </div>
          ))}
        </div>
      )}
      <PlaceholderRows count={1} className={players === null ? 'h-13' : undefined} />
    </ZonePlaceholder>
  );
}

/** Players the readiness zone shows to a DM role; null for the own line of a player */
const playersShown = (props: CampaignDashboardProps): number | null => (props.isDm ? props.members.filter((member) => member.role === 'player').length : null);

/** A zone in its place: placeholder while loading, nothing when there is nothing to show */
function DashboardZone({ props, zone, dictionary, ready, children }: { props: CampaignDashboardProps; zone: ZoneName; dictionary: TranslationDictionary; ready: boolean; children: ReactNode }) {
  const players = playersShown(props);
  // Known beforehand: guests and campaigns without players have no readiness
  const none = zone === 'readiness' && (props.isDm ? players === 0 : !props.members.some((member) => member.id === props.userId && member.role === 'player'));
  return (
    <KeptArea area={zoneArea(props.campaignPublicId, zone)} ready={ready} expected={zone !== 'attention' && !none} placeholder={zonePlaceholder(zone, dictionary, players)}>
      {children}
    </KeptArea>
  );
}

/** All zones while the keys are looked up; the server renders it too */
function DashboardPlaceholder({ props, dictionary }: { props: CampaignDashboardProps; dictionary: TranslationDictionary }) {
  return (
    <div className={ZONES_CLASS}>
      {(['attention', 'readiness', 'since'] as const).map((zone) => (
        <DashboardZone key={zone} props={props} zone={zone} dictionary={dictionary} ready={false}>
          {null}
        </DashboardZone>
      ))}
    </div>
  );
}

/** One open item: text, optional details link and answer buttons */
function AttentionRow({ icon, text, meta, href, linkLabel, children }: { icon: IconName; text: ReactNode; meta?: string; href?: string; linkLabel?: string; children?: ReactNode }) {
  return (
    <li className="realm-open-point gap-3 rounded-lg border border-line-subtle bg-surface-sunken p-3">
      <Icon name={icon} className="shrink-0 text-gold" />
      <div className="realm-open-point__row">
        <div className="min-w-0 sm:flex-1">
          {href ? (
            <a href={href} className="text-sm text-fg hover:text-accent">
              {text}
            </a>
          ) : (
            <p className="text-sm text-fg">{text}</p>
          )}
          {meta && <p className="text-2xs text-fg-muted">{meta}</p>}
        </div>
        <div className="flex flex-wrap gap-2 empty:hidden">
          {children}
          {href && linkLabel && (
            <a href={href} className="realm-btn realm-btn--ghost realm-btn--sm realm-open-point__link">
              <Icon name="arrow-right" />
              {linkLabel}
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

interface ReadinessZoneProps {
  dictionary: TranslationDictionary;
  lines: PlayerReadiness[];
  /** Players: their own line (the zone shows only that) */
  own: PlayerReadiness | null;
  members: CampaignPlayer[];
  records: CampaignCharacterRecord[];
  /** Opened character cards (portraits for the avatars' badges) */
  cards: ReadonlyMap<string, CardSummary>;
  campaignPublicId: string;
  characterName: (id: string) => string;
  when: (iso: string) => string;
}

/** "Ready for the session" (S7): one avatar per player for DM roles, the own line for players */
function ReadinessZone({ dictionary, lines, own, members, records, cards, campaignPublicId, characterName, when }: ReadinessZoneProps) {
  const t = dictionary.campaignDashboard.readiness;
  /** Player whose open points and fixes are shown below the row */
  const [selected, setSelected] = useState<string | null>(null);
  const publicIdOf = (id: string) => records.find((record) => record.id === id)?.publicId ?? null;

  if (own) {
    const character = own.character;
    const issue = character?.issues[0];
    const publicId = character ? publicIdOf(character.id) : null;
    const name = character ? characterName(character.id) : '';
    const text = !character ? t.own.noCharacter : issue ? formatMessage(t.own[issue], { character: name }) : formatMessage(t.own.ready, { character: name });
    const href = publicId && issue && issue !== 'approval' ? (issue === 'draft' ? characterEditPath(publicId) : characterPath(publicId)) : undefined;
    return (
      <Zone drawing={3} icon="swords" title={t.heading}>
        <ul>
          <AttentionRow icon={own.ready ? 'check' : 'hourglass'} text={text} href={href} linkLabel={t.open} />
        </ul>
      </Zone>
    );
  }

  const memberOf = (id: string) => members.find((member) => member.id === id);
  const nameOf = (id: string) => memberOf(id)?.name || dictionary.campaignLogs.someone;
  const ready = lines.filter((line) => line.ready).length;
  const waiting = lines.filter((line) => !line.ready);
  // Presence shows on the avatar's badge, so the collapsed list keeps only lines with something to fix besides it
  const toFix = waiting.filter((line) => !line.character || line.character.issues.length > 0);
  const shown = lines.find((line) => line.userId === selected) ?? null;
  // Compact by default (plan 20261219_plan_ui_feedback_round.md, 2.3): one avatar per player with a status ring,
  // one line per open point; the fix texts open with the player's avatar.
  return (
    <Zone
      drawing={3}
      icon="swords"
      title={t.heading}
      action={
        <div className="flex min-w-40 items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true">
            <div className="h-full rounded-full bg-success transition-all" style={{ width: `${lines.length ? (ready / lines.length) * 100 : 0}%` }} />
          </div>
          <span className="shrink-0 text-xs text-fg-muted">{formatMessage(t.count, { ready, total: lines.length })}</span>
        </div>
      }
    >
      <ul className="flex flex-wrap gap-x-4 gap-y-3" aria-label={t.heading}>
        {lines.map((line) => (
          <li key={line.userId}>
            <ReadinessAvatar
              line={line}
              member={memberOf(line.userId)}
              name={nameOf(line.userId)}
              characterLabel={line.character ? characterName(line.character.id) : t.noCharacter}
              portrait={line.character ? (cards.get(line.character.id)?.portrait ?? null) : null}
              art={line.character ? cards.get(line.character.id)?.art : undefined}
              selected={selected === line.userId}
              onSelect={() => setSelected(selected === line.userId ? null : line.userId)}
              t={t}
              when={when}
            />
          </li>
        ))}
      </ul>

      {shown ? (
        <ReadinessDetails line={shown} name={nameOf(shown.userId)} t={t} when={when} characterName={characterName} publicIdOf={publicIdOf} campaignPublicId={campaignPublicId} />
      ) : waiting.length === 0 ? (
        <p className="flex items-center gap-2 text-xs font-semibold text-success">
          <Icon name="check" />
          {t.allReady}
        </p>
      ) : toFix.length === 0 ? null : (
        <ul className="realm-open-points">
          {toFix.map((line) => {
            const character = line.character;
            const issue = character?.issues[0];
            const publicId = character ? publicIdOf(character.id) : null;
            const text = !character || !issue ? t.noCharacter : formatMessage(t.issues[issue], { character: characterName(character.id) });
            const more = (character?.issues.length ?? 0) - 1;
            return (
              <li key={line.userId} className="realm-open-point gap-2 text-xs">
                <Icon name="hourglass" className="shrink-0 text-warning" />
                <div className="realm-open-point__row">
                  <span className="font-semibold text-fg">{nameOf(line.userId)}</span>
                  <span className="min-w-0 text-fg-secondary sm:flex-1">
                    {text}
                    {more > 0 && <span className="text-fg-muted"> {formatMessage(t.more, { count: more })}</span>}
                  </span>
                  <span className="flex shrink-0 flex-wrap gap-x-4">
                    {issue === 'approval' && publicId && (
                      <a href={campaignCharacterPath(campaignPublicId, publicId)} className="realm-details-link">
                        {t.review}
                      </a>
                    )}
                    <button type="button" className="realm-details-link" onClick={() => setSelected(line.userId)}>
                      {t.howToFix}
                    </button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Zone>
  );
}

/** One player in the readiness row: profile picture with status ring, character badge, name */
function ReadinessAvatar({ line, member, name, characterLabel, portrait, art, selected, onSelect, t, when }: {
  line: PlayerReadiness;
  member: CampaignPlayer | undefined;
  name: string;
  characterLabel: string;
  portrait: PortraitRef | null;
  art?: string;
  selected: boolean;
  onSelect: () => void;
  t: TranslationDictionary['campaignDashboard']['readiness'];
  when: (iso: string) => string;
}) {
  const portraitUrl = usePortraitUrl(portrait);
  const painted = portrait ? null : portraitArt(art);
  const paintedUrl = useSrdPicture('art', painted && artPicturePath(painted));
  const ring = line.ready ? 'success' : 'warning';
  const presence = presenceText(line, t, when);
  const status = `${line.ready ? t.ready : t.notReady}, ${presence}`;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={formatMessage(t.showDetails, { name, status })}
      className={`flex w-24 flex-col items-center gap-1.5 rounded-xl p-1.5 text-center transition-colors hover:bg-surface-hover ${selected ? 'bg-surface-hover' : ''}`}
    >
      <UserAvatar
        src={member?.avatarUrl}
        name={name}
        size="md"
        ring={ring}
        characterSrc={portraitUrl ?? paintedUrl}
        presence={line.online ? 'online' : 'offline'}
        presenceLabel={presence}
      />
      <span className="w-full truncate text-2xs font-semibold text-fg">{name}</span>
      <span className="-mt-1 w-full truncate text-2xs text-fg-muted">{characterLabel}</span>
    </button>
  );
}

/** Online, last seen or never seen: the presence badge's text */
function presenceText(line: PlayerReadiness, t: TranslationDictionary['campaignDashboard']['readiness'], when: (iso: string) => string): string {
  if (line.online) return t.online;
  return line.lastSeen ? formatMessage(t.lastSeen, { time: when(line.lastSeen) }) : t.neverSeen;
}

/** What is open for one player and how it gets fixed */
function ReadinessDetails({ line, name, t, when, characterName, publicIdOf, campaignPublicId }: {
  line: PlayerReadiness;
  name: string;
  t: TranslationDictionary['campaignDashboard']['readiness'];
  when: (iso: string) => string;
  characterName: (id: string) => string;
  publicIdOf: (id: string) => string | null;
  campaignPublicId: string;
}) {
  const character = line.character;
  const publicId = character ? publicIdOf(character.id) : null;
  return (
    <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3 space-y-2">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg">
        <span className="font-semibold">{name}</span>
        <span className={`inline-flex items-center gap-1 text-2xs ${line.online ? 'text-success' : 'text-fg-muted'}`}>
          <Icon name="circle" />
          {presenceText(line, t, when)}
        </span>
        {line.ready && <span className="text-2xs font-semibold text-success">{t.ready}</span>}
      </p>
      {!line.ready && (
        <ul className="realm-open-points">
          {!character && <ReadinessIssue text={t.noCharacter} fix={t.fix.noCharacter} />}
          {character?.issues.map((issue) => (
            <ReadinessIssue
              key={issue}
              text={formatMessage(t.issues[issue], { character: characterName(character.id) })}
              fix={t.fix[issue]}
              href={issue === 'approval' && publicId ? campaignCharacterPath(campaignPublicId, publicId) : undefined}
              linkLabel={t.review}
            />
          ))}
          {line.online === false && <ReadinessIssue text={t.offline} fix={t.fix.offline} />}
        </ul>
      )}
    </div>
  );
}

function ReadinessIssue({ text, fix, href, linkLabel }: { text: string; fix: string; href?: string; linkLabel?: string }) {
  return (
    <li className="realm-open-point__row">
      <div className="min-w-0 sm:flex-1">
        <p className="text-xs text-fg">{text}</p>
        <p className="text-2xs text-fg-muted">{fix}</p>
      </div>
      {href && linkLabel && (
        <a href={href} className="realm-btn realm-btn--ghost realm-btn--sm realm-open-point__link">
          <Icon name="arrow-right" />
          {linkLabel}
        </a>
      )}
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
  const [presence, setPresence] = useState<Map<string, string> | null>(null);
  const [waiting, setWaiting] = useState<AttentionCharacter[]>([]);
  const [attentionFailed, setAttentionFailed] = useState(false);
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [hasMore, setHasMore] = useState(false);
  const [logFailed, setLogFailed] = useState(false);
  const [ledger, setLedger] = useState<OpenLedger | null>(null);
  const [requests, setRequests] = useState<OpenRequest[]>([]);
  /** Experience requests are loaded (or can't be); players have none here */
  const [requestsSettled, setRequestsSettled] = useState(!isDm);
  const [busy, setBusy] = useState<string | null>(null);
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
        const sheets = attention.unapproved.filter((item) => !held.has(item.characterId)).length;
        window.dispatchEvent(new CustomEvent('realm:ribbon-badge', { detail: { area: 'players', open: attention.partyRequests.length + attention.itemRequests.length + sheets } }));
      })
      .catch((err) => {
        console.warn('[dashboard] Checking approvals failed:', err);
        if (active) setStillApproved(new Set());
      });
    return () => {
      active = false;
    };
  }, [attention, waiting, campaignId, identity, records]);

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

  const characterName = (id: string) => cards.get(id)?.name ?? logT.unknownCharacter;
  const partyName = (id: string) => {
    const party = parties.parties.find((entry) => entry.id === id);
    return party ? parties.nameOf(party.name) : t.unknownParty;
  };
  const time = new Intl.DateTimeFormat(props.lang, { dateStyle: 'medium', timeStyle: 'short' });
  const when = (iso: string) => time.format(new Date(iso));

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
  const total = open ? attentionCount(open, advancement.length) : 0;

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
        setHasMore(false);
        setSince(new Date().toISOString());
      },
      t.since.allRead,
    );
  const logsHref = campaignLogsPath(campaignPublicId);
  const codexHref = `${campaignPath(campaignPublicId)}/codex`;
  const shownTitles = wikiNews.slice(0, WIKI_TITLES_SHOWN).map((entry) => entry.title).join(', ');
  const wikiNewsTitles = wikiNews.length > WIKI_TITLES_SHOWN ? formatMessage(t.since.titlesMore, { titles: shownTitles, count: wikiNews.length - WIKI_TITLES_SHOWN }) : shownTitles;

  // Waits for the approval check like the "Needs you" rows
  const readiness: PlayerReadiness[] =
    attention && stillApproved
      ? sessionReadiness({
          members: props.members,
          records,
          unapproved: new Set([...attention.unapproved, ...waiting].map((item) => item.characterId).filter((id) => !stillApproved.has(id))),
          presence,
          dmView: isDm,
        })
      : [];
  const ownLine = isDm ? null : (readiness.find((line) => line.userId === props.userId) ?? null);
  const showReadiness = isDm ? readiness.length > 0 : ownLine !== null;

  const showAttention = attentionFailed || total > 0;
  const checked = attentionFailed || (attention !== null && stillApproved !== null && toRead !== null);
  const zone = { props, dictionary };
  const answering = { cards, cardsRead, records, disabled: busy !== null, dictionary };

  return (
    <div className={ZONES_CLASS}>
      {/* Shown only while something is open (or loading it failed) */}
      <DashboardZone {...zone} zone="attention" ready={checked && requestsSettled}>
        {showAttention && (
        <Zone drawing={1} icon="bell" title={t.attention.heading} count={total}>
          {attentionFailed && <Alert tone="danger">{t.loadFailed}</Alert>}
          {open && total > 0 && (
            <ul className="space-y-2">
              {open.partyRequests.map((request) => {
                const key = `${request.partyId}:${request.characterId}`;
                return (
                  <AttentionRow
                    key={key}
                    icon="flag"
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
                  icon="level-up"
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
                  icon="heart-handshake"
                  text={formatMessage(t.attention.itemRequest, { character: characterName(item.characterId) })}
                  meta={when(item.createdAt)}
                  href={textBoardPath(campaignPublicId)}
                  linkLabel={t.review}
                />
              ))}
              {open.unapproved.map((item) => (
                <AttentionRow
                  key={`review:${item.characterId}`}
                  icon="shield-check"
                  text={formatMessage(t.attention.unapproved, { character: characterName(item.characterId) })}
                  meta={when(item.at)}
                  href={campaignCharacterPath(campaignPublicId, item.publicId)}
                  linkLabel={t.review}
                />
              ))}
              {open.proposals.map((item) => (
                <AttentionRow
                  key={`proposal:${item.characterId}`}
                  icon="pencil"
                  text={formatMessage(isDm ? t.attention.proposalAnswered : t.attention.proposalSent, { character: characterName(item.characterId) })}
                  meta={when(item.at)}
                  href={isDm ? campaignProposalPath(campaignPublicId, item.publicId) : characterPath(item.publicId)}
                  linkLabel={t.details}
                />
              ))}
            </ul>
          )}
        </Zone>
        )}
      </DashboardZone>

      <DashboardZone {...zone} zone="readiness" ready={checked}>
        {showReadiness && (
          <ReadinessZone
            dictionary={dictionary}
            lines={readiness}
            own={ownLine}
            members={props.members}
            records={records}
            cards={cards}
            campaignPublicId={campaignPublicId}
            characterName={characterName}
            when={when}
          />
        )}
      </DashboardZone>

      <DashboardZone {...zone} zone="since" ready={showSince || (entries !== null && wikiSettled)}>
        {showSince && (
          <Zone
            drawing={2}
            icon="clock"
            title={since ? t.since.heading : t.since.headingFirst}
            action={
              <div className="-ml-4 flex flex-wrap gap-x-2 sm:ml-0">
                <Button size="sm" variant="ghost" icon="check-check" busy={busy === 'read-all'} disabled={busy !== null} onClick={markAllRead}>
                  {t.since.markAllRead}
                </Button>
                <a href={logsHref} className="realm-btn realm-btn--ghost realm-btn--sm">
                  <Icon name="scroll-text" />
                  {t.since.openLog}
                </a>
              </div>
            }
          >
            {since && <p className="text-2xs text-fg-muted">{formatMessage(t.since.window, { time: when(since) })}</p>}
            {logFailed && <Alert tone="danger">{t.loadFailed}</Alert>}
            {wikiNews.length > 0 && (
              <div className="realm-dashboard-item">
                <button
                  type="button"
                  className="realm-dashboard-item__read"
                  aria-label={t.since.markRead}
                  title={t.since.markRead}
                  onClick={() =>
                    void markWikiNewsRead().catch((err) => {
                      console.error('[dashboard] Marking wiki entries read failed:', err);
                      showToast(t.since.markFailed, 'danger');
                    })
                  }
                >
                  <Icon name="book-open" className="realm-dashboard-item__icon text-accent" />
                  <Icon name="check" className="realm-dashboard-item__check" />
                </button>
                <a href={wikiNews.length === 1 ? `${codexHref}?entry=${wikiNews[0].code}` : `${codexHref}?new=1`} className="realm-dashboard-row min-w-0 flex-1">
                  <NewsText meta={t.since.wikiCategory}>
                    {wikiNews.length === 1 ? t.since.wikiOne : formatMessage(t.since.wikiMany, { count: wikiNews.length })}
                    <span className="block truncate text-xs text-fg-muted">{wikiNewsTitles}</span>
                  </NewsText>
                  <Icon name="chevron-right" className="shrink-0 text-fg-faint" />
                </a>
              </div>
            )}
            {groups.length > 0 && (
              <ul className="space-y-1">
                {groups.slice(0, GROUPS_SHOWN).map((group) => {
                  const style = SEVERITY_ICON[group.severity];
                  return (
                    <li key={group.key} className="realm-dashboard-item">
                      <button type="button" className="realm-dashboard-item__read" aria-label={t.since.markRead} title={t.since.markRead} onClick={() => markGroupRead(group)}>
                        <Icon name={style.icon} className={`realm-dashboard-item__icon ${style.tone}`} />
                        <Icon name="check" className="realm-dashboard-item__check" />
                      </button>
                      <a href={logGroupTarget(group, target)} className="realm-dashboard-row min-w-0 flex-1" onClick={() => markGroupRead(group)}>
                        <NewsText
                          meta={logT.categories[group.category]}
                          time={
                            <time className="text-fg-faint" dateTime={group.latest}>
                              {when(group.latest)}
                            </time>
                          }
                        >
                          {groupText(group)}
                        </NewsText>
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
        )}
      </DashboardZone>
    </div>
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

