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
import Button from '../../base/Button';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Icon from '../../base/Icon';
import IdentityGate from '../../identity/IdentityGate';
import { PortraitImage } from '../../character/wizard/StepDetails';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignWelcomePath } from '../../../lib/campaign/invites';
import { campaignPlayersPath, characterReviewPath, partyAnchor } from '../../../lib/campaign/dashboard';
import { campaignCharacterPath, characterPath } from '../../../lib/characters/paths';
import { fetchCampaignCharacterLists, openOwnSection } from '../../../lib/characters/client';
import { openGrantedSection } from '../../../lib/characters/sharing';
import type { ApprovalRecord, CampaignCharacterRecord, CharacterRecord } from '../../../lib/characters/wire';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { onCampaignKeysChanged, onIdentityUnlocked } from '../../../lib/realtime/events';
import type { CampaignCharacterLists } from '../../../lib/characters/server';
import { membersOf } from '../../../lib/campaign/parties';
import { changeRoster, EMPTY_ROSTER, fetchRoster, isCharacterInactive, isPartyInactive, type Roster } from '../../../lib/campaign/roster';
import { showToast } from '../../../lib/ui/toast';
import { PartyAssign, PartyFilter, usePartyData, type PartyData } from './CampaignParties';
import { AdvancementMarker } from '../players/CharacterOverview';
import HandoverDialog, { changeReserve } from '../../character/HandoverDialog';
import { useAdvancementFlags } from '../players/useAdvancementFlags';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';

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
}

/** Only completed characters are in play; drafts stay on the owner's dashboard */
async function openRows(props: CampaignCharactersProps, identity: Identity): Promise<Row[]> {
  const own = await Promise.all(
    props.own
      .filter((record) => record.status === 'complete')
      .map(async (record): Promise<Row> => {
        const card = await openOwnSection(record.id, 'card', record.sections.card, identity);
        const reserve = record.reserveCampaignId === props.campaignId;
        return { id: record.id, publicId: record.publicId, href: characterPath(record.publicId), card: card.ok ? card.value : null, ownerName: null, ownerId: props.userId, mine: !reserve, reserve };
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
      };
    }),
  );
  // Own characters first, characters in reserve last
  const all = [...own, ...rows];
  return [...all.filter((row) => !row.reserve), ...all.filter((row) => row.reserve)];
}

/** Inactive parties come from the roster settings; reloaded with the party data */
function useRoster(campaignId: string, run: unknown): Roster {
  const [roster, setRoster] = useState<Roster>(EMPTY_ROSTER);
  useEffect(() => {
    let active = true;
    fetchRoster(campaignId)
      .then((loaded) => active && setRoster(loaded))
      .catch((err) => console.warn('[characters] Loading the roster failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, run]);
  return roster;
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
  menu: ActionMenuItem[] | null;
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
      {menu && menu.length > 0 && (
        <div className="realm-character-card__menu relative z-10">
          <ActionMenu label={formatMessage(dictionary.roster.characterActions, { character: name })} items={menu} />
        </div>
      )}
    </li>
  );
}

function Lists({ props, identity, dictionary }: { props: CampaignCharactersProps; identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.review;
  const r = dictionary.roster;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [rosterRun, setRosterRun] = useState(0);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [handingOver, setHandingOver] = useState<string | null>(null);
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
  const roster = useRoster(props.campaignId, `${parties.memberships.length}:${rosterRun}`);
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

  if (failed) return <p className="text-xs text-fg-muted">{t.locked}</p>;
  if (!rows) return <Icon name="loader" className="animate-spin text-accent" />;

  const members = activeFilter ? membersOf(activeFilter, parties.memberships) : null;
  // In play: not set inactive in the roster
  const visible = rows.filter((row) => !isCharacterInactive(roster, row.id) && (!members || members.has(row.id)));
  const nameOf = (row: Row) => row.card?.name ?? dictionary.characters.card.unnamed;

  const setInactive = async (row: Row) => {
    try {
      await changeRoster(props.campaignId, { action: 'characterInactive', characterId: row.id, inactive: true });
      showToast(formatMessage(r.characterDeactivated, { character: nameOf(row) }));
      setRosterRun((count) => count + 1);
    } catch (err) {
      console.error('[characters] Setting a character inactive failed:', err);
      showToast(r.failed, 'danger');
    }
  };

  /** DM roles: the actions of the players page, without the party-specific ones */
  const menuFor = (row: Row): ActionMenuItem[] | null => {
    if (!props.isDm) return null;
    // Own characters in reserve are still the DM role's own (sheet, no review)
    const own = row.ownerId === props.userId;
    const items: ActionMenuItem[] = [{ id: 'open', label: own ? r.openSheet : r.viewCharacter, icon: 'eye', href: row.href }];
    if (!own) items.push({ id: 'propose', label: r.propose, icon: 'pencil', href: characterReviewPath(props.campaignPublicId, row.publicId) });
    if (parties.ready) items.push({ id: 'assign', label: r.manageParties, icon: 'flag', onSelect: () => setAssigning(row.id) });
    items.push({ id: 'inactive', label: r.setInactive, icon: 'circle-pause', onSelect: () => void setInactive(row) });
    // DM roles hand their own characters to players or park them in reserve
    if (own) {
      const h = dictionary.characters.handover;
      items.push({ id: 'handover', label: h.menuHandOver, icon: 'user-check', onSelect: () => setHandingOver(row.id) });
      items.push({ id: 'reserve', label: row.reserve ? h.menuUnreserve : h.menuReserve, icon: 'reserve', onSelect: () => void changeReserve(row.id, props.campaignId, !row.reserve, h, changed) });
    }
    if (!own) items.push({ id: 'remove', label: r.removeFromCampaign, icon: 'log-out', tone: 'danger', href: campaignCharacterPath(props.campaignPublicId, row.publicId) });
    return items;
  };

  const assigned = assigning ? rows.find((row) => row.id === assigning) : null;

  return (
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
              menu={menuFor(row)}
              advancing={advancing.has(row.id)}
            />
          ))}
        </ul>
      )}
      <HandoverDialog characterId={handingOver} onClose={() => setHandingOver(null)} identity={identity} campaignId={props.campaignId} onDone={changed} dictionary={dictionary} />
      {assigned && (
        <div className="space-y-2 rounded-lg border border-line-subtle bg-surface-sunken p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-fg-secondary">
              {r.manageParties}: {nameOf(assigned)}
            </p>
            <button type="button" className="realm-drawer__close" onClick={() => setAssigning(null)} aria-label={r.cancel}>
              <Icon name="close" />
            </button>
          </div>
          <PartyAssign campaignId={props.campaignId} characterId={assigned.id} isDm={props.isDm} data={parties} labels={p} />
        </div>
      )}
    </div>
  );
}

function CampaignCharactersView(props: CampaignCharactersProps) {
  const { lang, userId, campaignPublicId, canBring, own, others } = props;
  const dictionary = getTranslations(lang);
  const t = dictionary.characters.review;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [locked, setLocked] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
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

  const lists = (unlocked: Identity) => <Lists props={props} identity={unlocked} dictionary={dictionary} />;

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
      {identity && lists(identity)}
      {!identity && locked && !unlocking && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-fg-muted">{t.locked}</p>
          <Button variant="secondary" size="sm" icon="lock-open" onClick={() => setUnlocking(true)}>
            {t.unlock}
          </Button>
        </div>
      )}
      {!identity && unlocking && (
        <IdentityGate userId={userId} labels={dictionary.identity} compact>
          {lists}
        </IdentityGate>
      )}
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
