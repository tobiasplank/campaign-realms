/**
 * The group on the campaign's overview (plan sections 6.5 and 6.11; redesign,
 * stage 5): the player characters that are in play, completed and not set
 * inactive (roster). A tile opens the character sheet (the owner's own page,
 * else the campaign view); its three-dot menu holds what the reader may do
 * with it. Players see their own character in a zone of its own first. DM
 * roles see who plays each, who is there and what is still missing before the
 * session (overviewPeople.ts), and the hit points while a session runs.
 * Approvals are handled under "Needs you", not here.
 *
 * Names and portraits need keys, so the tiles decrypt in the browser once
 * the member's keys are unlocked.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import ActionMenu from '../../base/ActionMenu';
import { later } from '../../base/Later';
import { KeptArea, PlaceholderBar } from '../../base/Placeholder';
import UnlockNotice from '../../identity/UnlockNotice';
import PortraitImage from '../../character/PortraitImage';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/dashboards';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/logs';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignWelcomePath } from '../../../lib/campaign/invites';
import { campaignPlayersPath, partyAnchor } from '../../../lib/campaign/paths';
import { campaignCharacterPath, characterPath } from '../../../lib/characters/paths';
import { fetchCampaignCharacterLists, openOwnSection } from '../../../lib/characters/client';
import { openGrantedSection } from '../../../lib/characters/sharing';
import type { ApprovalRecord, CampaignCharacterRecord, CharacterRecord } from '../../../lib/characters/wire';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { onCampaignKeysChanged, onIdentityUnlocked } from '../../../lib/realtime/events';
import type { CampaignCharacterLists, CampaignPlayer } from '../../../lib/characters/server';
import { membersOf } from '../../../lib/campaign/parties';
import { isCharacterInactive, isPartyInactive } from '../../../lib/campaign/roster';
import { PartyFilter } from './CampaignParties';
import { usePartyData } from './usePartyData';
import { AdvancementMarker } from '../players/CharacterOverview';
import { useCharacterMenu, type MenuCharacter } from '../players/CharacterMenu';
import { useRoster } from '../players/useRoster';
import { useAdvancementFlags } from '../players/useAdvancementFlags';
import type { PlayerReadiness } from '../../../lib/campaign/readiness';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import { noOverviewPeople, onOverviewPeople, overviewPeople } from '../../../lib/campaign/overviewPeople';
import type { RunningSession } from '../../../lib/campaign/sessionTimer';
import { ago } from '../../../lib/ui/ago';
import GroupMember from '../dashboard/GroupMember';
import OverviewZone, { PLACE } from '../dashboard/OverviewZone';
import OwnCharacter from '../dashboard/OwnCharacter';
import type { Vitals as Values } from '../dashboard/vital';
import { useRunningSession } from './useRunningSession';
import '../../../styles/dashboard.css';

const Vitals = later(() => import('../dashboard/Vitals'));

interface CampaignCharactersProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  isDm: boolean;
  /** Guests watch only; they have no "My characters" */
  canBring: boolean;
  /** The member's own characters in this campaign, with their owner grants */
  own: CharacterRecord[];
  ownApprovals: Record<string, ApprovalRecord[]>;
  /** Own characters that have no play state yet */
  untouched?: string[];
  /** Everyone else's characters (sections as RLS allows) */
  others: CampaignCharacterRecord[];
  /** Advancement rules, for the "Advancement" marker */
  advancement: Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>;
  /** Players without a character stand in the group too, for DM roles */
  members: CampaignPlayer[];
  /** The session as the server saw it; hit points show while one runs */
  session: RunningSession | null;
  /** Reloads the lists after a change made here (handover, reserve) */
  onChanged?: () => void;
}

interface Row {
  id: string;
  publicId: string;
  href: string;
  card: CharacterCardSection | null;
  /** null for the member's own characters */
  ownerName: string | null;
  ownerId: string;
  /** The member's own playable character (not one parked in reserve) */
  mine: boolean;
  /** Parked in reserve by its owner (a DM role) for a later player */
  reserve: boolean;
  /** An own character whose keys are in order, so it can be passed on */
  passable: boolean;
}

/** Only completed characters are in play; drafts stay on the owner's dashboard */
async function openRows(props: CampaignCharactersProps, identity: Identity): Promise<Row[]> {
  const own = await Promise.all(
    props.own
      .filter((record) => record.status === 'complete')
      .map(async (record): Promise<Row> => {
        const card = await openOwnSection(record.id, 'card', record.sections.card, identity);
        const reserve = record.reserveCampaignId === props.campaignId;
        return { id: record.id, publicId: record.publicId, href: characterPath(record.publicId), card: card.ok ? card.value : null, ownerName: null, ownerId: props.userId, mine: !reserve, reserve, passable: !record.rekeyRequired && !record.handoverFrom };
      }),
  );

  const others = props.others.filter((record) => record.status === 'complete');
  const keys = others.length > 0 ? await ensureCampaignKeys(props.campaignId, identity) : null;
  const rows = await Promise.all(
    others.map(async (record): Promise<Row> => {
      const card = keys ? await openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys) : null;
      return {
        id: record.id,
        publicId: record.publicId,
        href: campaignCharacterPath(props.campaignPublicId, record.publicId),
        card: card?.ok ? card.value : null,
        ownerName: record.owner.name,
        ownerId: record.owner.id,
        mine: false,
        reserve: record.reserve === true,
        passable: false,
      };
    }),
  );
  // Own characters first, characters in reserve last
  const all = [...own, ...rows];
  return [...all.filter((row) => !row.reserve), ...all.filter((row) => row.reserve)];
}

const NOBODY: CampaignCharacterRecord[] = [];
const NONE: readonly string[] = [];
const PICTURE = 'realm-group__picture';

const groupArea = (props: CampaignCharactersProps) => `campaign:${props.campaignPublicId}:characters`;
const ownArea = (props: CampaignCharactersProps) => `campaign:${props.campaignPublicId}:own`;
/** Players come with a character of their own; DM roles find theirs in the group */
const hasOwnZone = (props: CampaignCharactersProps) => !props.isDm && props.own.some((record) => record.status === 'complete');

/** The heading of the group with what leads on from it */
function GroupZone({ props, note, running = false, dictionary, children }: { props: CampaignCharactersProps; note?: string; running?: boolean; dictionary: TranslationDictionary; children: ReactNode }) {
  const t = dictionary.campaignDashboard.group;
  const players = campaignPlayersPath(props.campaignPublicId);
  const link = (href: string, label: string) => (
    <a className="realm-btn realm-btn--ghost realm-btn--sm" href={href}>
      {label}
    </a>
  );
  const bring = props.canBring && (props.isDm || props.own.length > 0);
  return (
    <OverviewZone
      title={hasOwnZone(props) ? t.withYou : t.heading}
      note={note}
      acts={bring ? 'below' : undefined}
      actions={
        <>
          {bring && link(campaignWelcomePath(props.campaignPublicId), t.bring)}
          {running && props.isDm ? link(`${players}/distribute`, t.distribute) : link(`${players}?tab=characters`, props.isDm ? t.manage : t.showAll)}
        </>
      }
    >
      {children}
    </OverviewZone>
  );
}

/** The zones' places while the characters are opened */
function PendingCards({ props, dictionary }: { props: CampaignCharactersProps; dictionary: TranslationDictionary }) {
  const count = [...props.own, ...props.others].filter((record) => record.status === 'complete').length;
  const own = hasOwnZone(props);
  return (
    <>
      {own && (
        <KeptArea
          area={ownArea(props)}
          ready={false}
          className={PLACE.own}
          placeholder={
            <OverviewZone title={dictionary.campaignDashboard.own.heading}>
              <div className="realm-own" aria-hidden="true">
                <PlaceholderBar className="realm-own__picture block" />
                <div className="space-y-3 pt-2">
                  <PlaceholderBar className="block h-6 w-3/4" />
                  <PlaceholderBar className="block h-4 w-1/2" />
                </div>
              </div>
            </OverviewZone>
          }
        >
          {null}
        </KeptArea>
      )}
      <KeptArea
        area={groupArea(props)}
        ready={false}
        className={PLACE.group}
        placeholder={
          <GroupZone props={props} dictionary={dictionary}>
            <ul className="realm-group" aria-hidden="true">
              {Array.from({ length: Math.max(count - (own ? 1 : 0), 1) }, (_, index) => (
                <li key={index} className="realm-group__member">
                  <PlaceholderBar className={`${PICTURE} block`} />
                  <PlaceholderBar className="block h-4 w-3/4" />
                </li>
              ))}
            </ul>
          </GroupZone>
        }
      >
        {null}
      </KeptArea>
    </>
  );
}

function Lists({ props, identity, dictionary }: { props: CampaignCharactersProps; identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.campaignDashboard;
  const { readiness, showReasons } = useSyncExternalStore(onOverviewPeople, overviewPeople, noOverviewPeople);
  const { session } = useRunningSession(props.campaignId, props.session);
  const [{ read: vitals, unread }, setVitals] = useState<Values>({ read: new Map(), unread: new Set() });
  const [attempt, setAttempt] = useState(0);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const changed = () => props.onChanged?.();
  // Drafts have no values yet
  const readable = useMemo(() => ({ own: props.own.filter(({ status }) => status === 'complete'), others: props.others.filter(({ status }) => status === 'complete') }), [props.own, props.others]);

  useEffect(() => {
    let active = true;
    openRows(props, identity)
      .then((result) => active && setRows(result))
      .catch((err) => {
        console.error('[characters] Opening the campaign characters failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [props, identity]);

  const p = dictionary.parties;
  const parties = usePartyData(props.campaignId, identity, props.lang);
  const { roster, settled: rosterSettled, reload: reloadRoster } = useRoster(props.campaignId);
  const known = new Set([...props.own, ...props.others].map((record) => record.id));
  const nameById = new Map((rows ?? []).flatMap((row) => (row.card ? [[row.id, row.card.name] as const] : [])));
  const menu = useCharacterMenu({
    campaignId: props.campaignId,
    campaignPublicId: props.campaignPublicId,
    identity,
    isDm: props.isDm,
    parties,
    roster,
    npcIds: new Set(parties.memberships.map((row) => row.characterId).filter((id) => !known.has(id))),
    own: new Set((rows ?? []).filter((row) => row.ownerId === props.userId).map((row) => row.id)),
    nameOf: (id) => nameById.get(id) ?? null,
    onRosterChanged: reloadRoster,
    onChanged: changed,
    lang: props.lang,
    dictionary,
  });
  const [filter, setFilter] = useState<string | null>(null);
  // A dissolved party can't stay selected
  const activeFilter = filter && parties.parties.some((party) => party.id === filter) ? filter : null;
  const playersHref = campaignPlayersPath(props.campaignPublicId);
  const advancing = useAdvancementFlags(
    props.campaignId,
    identity,
    props.advancement,
    (rows ?? []).map((row) => ({ id: row.id, ownerId: row.ownerId, level: row.card?.level ?? null })),
  );

  if (failed && !rows) {
    return (
      <div className={PLACE.group}>
        <GroupZone props={props} dictionary={dictionary}>
          <p className="text-fg-secondary">{dictionary.characters.review.locked}</p>
        </GroupZone>
      </div>
    );
  }
  // Parties add the filter and a line per card, the roster takes cards away: together, so nothing jumps
  if (!rows || !(parties.ready || parties.failed) || !rosterSettled) return <PendingCards props={props} dictionary={dictionary} />;

  const members = activeFilter ? membersOf(activeFilter, parties.memberships) : null;
  // In play: not set inactive in the roster
  const visible = rows.filter((row) => !isCharacterInactive(roster, row.id) && (!members || members.has(row.id)));
  const nameOf = (row: Row) => row.card?.name ?? dictionary.characters.card.unnamed;

  const target = (row: Row): MenuCharacter => {
    const own = row.ownerId === props.userId;
    return { id: row.id, publicId: row.publicId, name: nameOf(row), npc: false, mine: own, reserve: row.reserve, passable: own && row.passable };
  };
  const opened = visible.find((row) => row.id === menu.openRow);

  const mainOwn = hasOwnZone(props) ? (rows.find((row) => row.mine && !isCharacterInactive(roster, row.id)) ?? null) : null;
  const group = visible.filter((row) => row !== mainOwn);
  const running = session !== null;
  // Players who have no character here, or none that is finished, are still missing; a filter asks for characters
  const shown = new Set(rows.map((row) => row.id));
  const without = props.isDm && !members ? (readiness ?? []).filter((line) => !line.character || !shown.has(line.character.id)) : [];
  // Counted is who stands here: a character set inactive waits for nobody
  const counted = (readiness ?? []).filter((line) => !line.character || !isCharacterInactive(roster, line.character.id));
  const ready = counted.filter((line) => line.ready).length;
  // Once the session runs nobody waits for anybody
  const note = !props.isDm || running || counted.length === 0 ? undefined : ready === counted.length ? t.readiness.allReady : formatMessage(t.readiness.count, { ready, total: counted.length });

  const describe = (row: Row) => {
    if (!row.card) return undefined;
    return row.card.classLabel ? formatMessage(t.group.classLevel, { class: row.card.classLabel.replaceAll('/', '/\u200b'), level: row.card.level }) : formatMessage(dictionary.characters.card.level, { level: row.card.level });
  };
  const picture = (row: Row, className: string) => <PortraitImage portrait={row.card?.portrait ?? null} art={row.card?.art} alt={formatMessage(dictionary.characters.card.portraitAlt, { name: nameOf(row) })} className={className} />;
  const actionMenu = (row: Row) => {
    const items = menu.items(row.id, target(row));
    return items.length > 0 && <ActionMenu label={formatMessage(dictionary.roster.characterActions, { character: nameOf(row) })} items={items} />;
  };
  // With a single party its name says nothing new
  const pcParties = parties.parties.filter((party) => party.cast === 'pc');
  const several = pcParties.length > 1;
  // A party everyone belongs to filters nothing
  const filters = activeFilter !== null || several || pcParties.some((party) => rows.some((row) => !membersOf(party.id, parties.memberships).has(row.id)));
  const extra = (row: Row) => {
    const active = several ? parties.memberships.filter((membership) => membership.characterId === row.id && membership.status === 'active' && !isPartyInactive(roster, membership.partyId)) : [];
    return (
      <>
        {active.map((membership) => {
          const party = parties.parties.find((entry) => entry.id === membership.partyId);
          return (
            <a key={membership.partyId} href={`${playersHref}#${partyAnchor(membership.partyId)}`} className="realm-group__party">
              {party ? parties.nameOf(party.name) : p.unknownParty}
            </a>
          );
        })}
        {advancing.has(row.id) && (
          <p>
            <AdvancementMarker label={dictionary.players.advancement} />
          </p>
        )}
      </>
    );
  };
  /** DM roles know who is there: "online", "2 hr. ago" */
  const seen = (line: PlayerReadiness) => (line.online ? t.readiness.online : line.lastSeen ? ago(props.lang, line.lastSeen, Date.now(), 'short') : t.readiness.neverSeen);
  /** Before the session only: once it runs, everybody who plays is there */
  const why = (line: PlayerReadiness, name: string) => (!running && !line.ready && showReasons ? { onWhy: () => showReasons(line.userId), whyLabel: formatMessage(t.readiness.showReasons, { name }) } : {});

  const member = (row: Row) => {
    const line = props.isDm ? readiness?.find((entry) => entry.userId === row.ownerId) : undefined;
    const owner = row.reserve ? dictionary.characters.handover.reserveTag : row.mine ? dictionary.characters.review.you : (row.ownerName ?? undefined);
    return (
      <GroupMember
        key={row.id}
        picture={picture(row, PICTURE)}
        name={nameOf(row)}
        href={row.href}
        hrefLabel={`${nameOf(row)}: ${dictionary.characters.card.open}`}
        line={describe(row)}
        vital={running ? vitals.get(row.id) : undefined}
        owner={owner}
        seen={line && !row.reserve ? seen(line) : undefined}
        online={line && !row.reserve ? line.online === true : undefined}
        {...(line?.character?.id === row.id ? why(line, row.ownerName ?? nameOf(row)) : {})}
        extra={extra(row)}
        menu={actionMenu(row)}
        dictionary={dictionary}
      />
    );
  };

  const hurt = (list: readonly Row[], text: string) => {
    const names = list.filter((row) => unread.has(row.id)).map(nameOf);
    return (
      names.length > 0 && (
        <p className="realm-group__unread" role="status">
          {formatMessage(text, { names: new Intl.ListFormat(props.lang, { type: 'conjunction' }).format(names) })}{' '}
          <button type="button" className="realm-details-link" onClick={() => setAttempt((count) => count + 1)}>
            {t.group.retry}
          </button>
        </p>
      )
    );
  };

  return (
    <>
      {(props.isDm ? running : mainOwn !== null) && <Vitals campaignId={props.campaignId} identity={identity} own={readable.own} shared={props.isDm ? readable.others : NOBODY} untouched={props.untouched ?? NONE} attempt={attempt} onRead={setVitals} />}
      {hasOwnZone(props) && (
        <KeptArea area={ownArea(props)} ready className={PLACE.own} placeholder={null}>
          {mainOwn && (
            <OwnCharacter
              picture={picture(mainOwn, 'realm-own__picture')}
              name={nameOf(mainOwn)}
              href={mainOwn.href}
              line={describe(mainOwn) ?? ''}
              vital={vitals.get(mainOwn.id)}
              readiness={readiness?.find((line) => line.character?.id === mainOwn.id) ?? null}
              extra={
                <>
                  {hurt([mainOwn], t.own.unread)}
                  {extra(mainOwn)}
                </>
              }
              menu={actionMenu(mainOwn)}
              lang={props.lang}
              dictionary={dictionary}
            />
          )}
        </KeptArea>
      )}
      <KeptArea area={groupArea(props)} ready className={PLACE.group} placeholder={null}>
        <GroupZone props={props} note={note} running={running} dictionary={dictionary}>
          <div className="space-y-4">
            {filters && <PartyFilter data={parties} value={activeFilter} onChange={setFilter} labels={p} cast="pc" />}
            {group.length + without.length > 0 ? (
              <ul className="realm-group" data-vitals={(running && props.isDm) || undefined}>
                {group.map(member)}
                {without.map((line) => {
                  const player = props.members.find(({ id }) => id === line.userId);
                  const name = player?.name || dictionary.campaignLogs.someone;
                  return (
                    <GroupMember
                      key={line.userId}
                      picture={player?.avatarUrl ? <img src={player.avatarUrl} alt="" className={`${PICTURE} object-cover`} /> : <PortraitImage portrait={null} alt="" className={PICTURE} />}
                      name={name}
                      line={line.character ? dictionary.characters.card.draft : t.readiness.noCharacter}
                      owner={seen(line)}
                      online={line.online === true}
                      {...why(line, name)}
                      dictionary={dictionary}
                    />
                  );
                })}
              </ul>
            ) : (
              <p className="text-fg-secondary">{members ? p.filterEmpty : props.isDm ? t.group.empty : t.group.emptyPlayer}</p>
            )}
            {running && props.isDm && hurt(group, t.group.unread)}
            {/* The tiles are too narrow for a panel, so it opens below them */}
            {opened && menu.panel(opened.id, target(opened))}
            {menu.dialogs}
          </div>
        </GroupZone>
      </KeptArea>
    </>
  );
}

function CampaignCharactersView(props: CampaignCharactersProps) {
  const { lang, userId, own, others } = props;
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignDashboard.group;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [locked, setLocked] = useState(false);
  const hasRows = own.length + others.length > 0 || (props.isDm && props.members.some((member) => member.role === 'player'));

  useEffect(() => {
    if (!hasRows) return;
    let active = true;
    const check = () =>
      loadIdentityState(userId)
        .then((state) => {
          if (!active) return;
          if (state.state === 'unlocked') setIdentity(state.identity);
          else setLocked(true);
        })
        .catch(() => active && setLocked(true));
    void check();
    // Unlocking in another island (the dashboard) opens the lists too
    const stop = onIdentityUnlocked(() => void check());
    return () => {
      active = false;
      stop();
    };
  }, [userId, hasRows]);

  if (hasRows && identity) return <Lists props={props} identity={identity} dictionary={dictionary} />;
  if (hasRows && !locked) return <PendingCards props={props} dictionary={dictionary} />;
  return (
    <div className={PLACE.group}>
      <GroupZone props={props} dictionary={dictionary}>
        {hasRows ? <UnlockNotice labels={dictionary.identity} text={dictionary.characters.review.locked} /> : <p className="text-fg-secondary">{props.isDm ? t.empty : t.emptyPlayer}</p>}
      </GroupZone>
    </div>
  );
}

const LIST_TABLES = ['characters', 'character_edits', 'character_approvals', 'character_key_grants', 'campaign_members'] as const;

/**
 * Keeps the lists current (phase F3): change signals of the campaign reload
 * them through the API, new campaign keys reopen them.
 */
export default function CampaignCharacters(props: CampaignCharactersProps) {
  const [lists, setLists] = useState<CampaignCharacterLists>({ own: props.own, ownApprovals: props.ownApprovals, untouched: props.untouched, others: props.others });

  const reload = useCallback(async () => {
    try {
      setLists(await fetchCampaignCharacterLists(props.campaignId));
    } catch (err) {
      console.error('[characters] Reloading the campaign characters failed:', err);
    }
  }, [props.campaignId]);

  useRealtime(props.campaignId, LIST_TABLES, () => void reload(), { throttleMs: 1500 });
  useEffect(() => onCampaignKeysChanged(props.campaignId, () => setLists((current) => ({ ...current }))), [props.campaignId]);

  return <CampaignCharactersView {...props} {...lists} onChanged={() => void reload()} />;
}
