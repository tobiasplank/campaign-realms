/**
 * Characters on the campaign page (plan sections 6.5 and 6.11): compact
 * cards for the player characters that are in play: completed and not set
 * inactive (roster). The member's own characters come first and glow; the
 * cards fill a row and wrap when it is full. A card opens the character
 * sheet (the owner's own page, else the campaign view); a party opens its
 * place on the players page. DM roles get a three-dot menu on hover.
 * Approvals are handled under "Needs you", not here.
 *
 * Names and portraits need keys, so the cards decrypt in the browser once
 * the member's keys are unlocked.
 */
import { useCallback, useEffect, useState } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Icon from '../../base/Icon';
import { KeptArea, PlaceholderCards } from '../../base/Placeholder';
import UnlockNotice from '../../identity/UnlockNotice';
import PortraitImage from '../../character/PortraitImage';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/identity';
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
import type { CampaignCharacterLists } from '../../../lib/characters/server';
import { membersOf } from '../../../lib/campaign/parties';
import { isCharacterInactive, isPartyInactive, type Roster } from '../../../lib/campaign/roster';
import { PartyFilter } from './CampaignParties';
import { usePartyData, type PartyData } from './usePartyData';
import { AdvancementMarker } from '../players/CharacterOverview';
import { useCharacterMenu, type MenuCharacter } from '../players/CharacterMenu';
import { useRoster } from '../players/useRoster';
import { useAdvancementFlags } from '../players/useAdvancementFlags';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import '../../../styles/campaign.css';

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
  /** Everyone else's characters (sections as RLS allows) */
  others: CampaignCharacterRecord[];
  /** Advancement rules, for the "Advancement" marker */
  advancement: Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>;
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

/**
 * One character: the whole card opens the sheet (stretched link); party
 * links and the DM menu sit above it.
 */
function CharacterCard({
  row,
  parties,
  roster,
  playersHref,
  dictionary,
  menu,
  advancing,
}: {
  row: Row;
  parties: PartyData;
  roster: Roster;
  playersHref: string;
  dictionary: TranslationDictionary;
  menu: ActionMenuItem[];
  advancing: boolean;
}) {
  const { card, ownerName } = row;
  const name = card?.name ?? dictionary.characters.card.unnamed;
  const active = parties.memberships.filter((membership) => membership.characterId === row.id && membership.status === 'active' && !isPartyInactive(roster, membership.partyId));
  const partyName = (id: string) => {
    const party = parties.parties.find((entry) => entry.id === id);
    return party ? parties.nameOf(party.name) : dictionary.parties.unknownParty;
  };
  const details = [card?.classLabel, card ? formatMessage(dictionary.characters.card.level, { level: card.level }) : null, row.reserve ? dictionary.characters.handover.reserveTag : row.mine ? dictionary.characters.review.you : ownerName].filter(Boolean).join(' · ');
  return (
    <li className="realm-character-card" data-mine={row.mine ? 'true' : undefined}>
      <PortraitImage portrait={card?.portrait ?? null} art={card?.art} alt={formatMessage(dictionary.characterWizard.detailsStep.portraitAlt, { name })} className="w-12 h-12 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2">
          <a href={row.href} className="realm-character-card__open truncate text-sm font-semibold text-heading" aria-label={`${name}: ${dictionary.characters.card.open}`}>
            {name}
          </a>
          {advancing && <AdvancementMarker label={dictionary.players.advancement} />}
        </p>
        <p className="truncate text-2xs text-fg-muted">{details}</p>
        {active.length > 0 && (
          <p className="relative z-10 flex min-w-0 flex-wrap items-center gap-x-1.5 text-2xs">
            <Icon name="flag" className="text-fg-faint" />
            {active.map((membership) => (
              <a key={membership.partyId} href={`${playersHref}#${partyAnchor(membership.partyId)}`} className="truncate text-accent hover:underline">
                {partyName(membership.partyId)}
              </a>
            ))}
          </p>
        )}
      </div>
      {menu.length > 0 && (
        <div className="realm-character-card__menu relative z-10">
          <ActionMenu label={formatMessage(dictionary.roster.characterActions, { character: name })} items={menu} />
        </div>
      )}
    </li>
  );
}

const cardsArea = (props: CampaignCharactersProps) => `campaign:${props.campaignPublicId}:characters`;

/** The cards' place while they are opened */
function PendingCards({ props }: { props: CampaignCharactersProps }) {
  const count = [...props.own, ...props.others].filter((record) => record.status === 'complete').length;
  return (
    <KeptArea area={cardsArea(props)} ready={false} expected={count > 0} placeholder={<PlaceholderCards count={Math.max(count, 1)} />}>
      {null}
    </KeptArea>
  );
}

function Lists({ props, identity, dictionary }: { props: CampaignCharactersProps; identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.review;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const changed = () => props.onChanged?.();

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

  if (failed && !rows) return <p className="text-xs text-fg-muted">{t.locked}</p>;
  // Parties add the filter and a line per card, the roster takes cards away: together, so nothing jumps
  if (!rows || !(parties.ready || parties.failed) || !rosterSettled) return <PendingCards props={props} />;

  const members = activeFilter ? membersOf(activeFilter, parties.memberships) : null;
  // In play: not set inactive in the roster
  const visible = rows.filter((row) => !isCharacterInactive(roster, row.id) && (!members || members.has(row.id)));
  const nameOf = (row: Row) => row.card?.name ?? dictionary.characters.card.unnamed;

  const target = (row: Row): MenuCharacter => {
    const own = row.ownerId === props.userId;
    return { id: row.id, publicId: row.publicId, name: nameOf(row), npc: false, mine: own, reserve: row.reserve, passable: own && row.passable };
  };
  const opened = visible.find((row) => row.id === menu.openRow);

  return (
    <KeptArea area={cardsArea(props)} ready placeholder={null}>
      <div className="space-y-4">
        {parties.parties.some((party) => party.cast === 'pc') && <PartyFilter data={parties} value={activeFilter} onChange={setFilter} labels={p} cast="pc" />}
        {members && visible.length === 0 && <p className="text-xs text-fg-muted">{p.filterEmpty}</p>}
        {visible.length > 0 && (
          <ul className="realm-character-grid">
            {visible.map((row) => (
              <CharacterCard
                key={row.id}
                row={row}
                parties={parties}
                roster={roster}
                playersHref={playersHref}
                dictionary={dictionary}
                menu={menu.items(row.id, target(row))}
                advancing={advancing.has(row.id)}
              />
            ))}
          </ul>
        )}
        {/* The cards are too narrow for a panel, so it opens below them */}
        {opened && menu.panel(opened.id, target(opened))}
        {menu.dialogs}
      </div>
    </KeptArea>
  );
}

function CampaignCharactersView(props: CampaignCharactersProps) {
  const { lang, userId, campaignPublicId, canBring, own, others } = props;
  const dictionary = getTranslations(lang);
  const t = dictionary.characters.review;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [locked, setLocked] = useState(false);
  const hasRows = own.length + others.length > 0;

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

  return (
    <section className="@container p-5 realm-frame realm-frame--standard space-y-4" data-drawing="2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="flex items-center gap-2 font-serif font-bold text-heading">
            <Icon name="users" className="text-accent" />
            {t.heading}
          </h3>
          <p className="text-xs text-fg-muted">
            {canBring && own.length === 0 ? t.myEmpty : hasRows ? t.text : t.empty}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canBring && (
            // The welcome page offers both: create a new character or bring one
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={campaignWelcomePath(campaignPublicId)}>
              <Icon name="plus" />
              {t.add}
            </a>
          )}
          <a className="realm-btn realm-btn--secondary realm-btn--sm" href={`${campaignPlayersPath(campaignPublicId)}?tab=characters`}>
            <Icon name="arrow-right" />
            {dictionary.npcs.showAll}
          </a>
        </div>
      </div>
      {identity && <Lists props={props} identity={identity} dictionary={dictionary} />}
      {!identity && !locked && hasRows && <PendingCards props={props} />}
      {!identity && locked && <UnlockNotice labels={dictionary.identity} text={t.locked} />}
    </section>
  );
}

const LIST_TABLES = ['characters', 'character_approvals', 'character_key_grants', 'campaign_members'] as const;

/**
 * Keeps the lists current (phase F3): change signals of the campaign reload
 * them through the API, new campaign keys reopen them.
 */
export default function CampaignCharacters(props: CampaignCharactersProps) {
  const [lists, setLists] = useState<CampaignCharacterLists>({ own: props.own, ownApprovals: props.ownApprovals, others: props.others });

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
