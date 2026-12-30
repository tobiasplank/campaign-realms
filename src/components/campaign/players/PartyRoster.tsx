/**
 * Adventuring parties with their characters and players (plan
 * documentation/20261211_plan_campaign_dashboard_modules.md, section 3).
 *
 * Every member sees every party, its leader, the vote and which player plays
 * which character. Three-dot menus offer what the caller may do: DM roles
 * manage parties, characters, leaders and the inactive state; players manage
 * their own characters and vote for a leader.
 */
import { useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import Icon from '../../base/Icon';
import SelectField from '../../base/SelectField';
import Tag from '../../base/Tag';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import ConfirmBar, { type Confirmation } from '../../base/ConfirmBar';
import CharacterAvatar from '../../character/CharacterAvatar';
import { useWikiImage } from '../../codex/useWikiImage';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CardSummary } from '../../../lib/campaign/characterCards';
import { AlreadyDecidedError } from '../../../lib/campaign/alreadyDecided';
import { acceptPartyRequest, joinParty, type OpenParty, type PartyMembership } from '../../../lib/campaign/parties';
import {
  changeRoster,
  eligibleOf,
  isCharacterInactive,
  isPartyInactive,
  settingsOf,
  tallyParty,
  voteOf,
  type RosterAction,
} from '../../../lib/campaign/roster';
import { sheetHrefs } from '../../../lib/characters/paths';
import { npcPath, partyAnchor } from '../../../lib/campaign/paths';
import type { NpcSummary } from './useNpcSummaries';
import { useRoster } from './useRoster';
import { useCharacterMenu, type MenuCharacter } from './CharacterMenu';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { scrollBehavior } from '../../../lib/ui/motion';
import { dissolveParty, PartyForm } from '../workspace/CampaignParties';
import type { PartyData } from '../workspace/usePartyData';
import PartyStorage from '../distribution/PartyStorage';

/**
 * Links from other pages point at a party with #party-<id>. The roster
 * renders after the browser looked for the anchor, so the party scrolls
 * itself into view once it appears (once per page load).
 */
let scrolledToLinked = false;
const scrollToLinked = (element: HTMLLIElement | null) => {
  if (!element || scrolledToLinked || window.location.hash !== `#${element.id}`) return;
  scrolledToLinked = true;
  requestAnimationFrame(() => element.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }));
};
import type { ContentSource } from '../../../lib/rules/srd521/content';
import type { CampaignModules } from '../../../types/database.types';
import type { Locale } from '../../../i18n';
import type { PartyCast, PartyPicture } from '../../../lib/campaign/party';
import { cropFrameStyle } from '../../../lib/images/crop';
import '../../../styles/campaign.css';

interface PartyRosterProps {
  campaignId: string;
  campaignPublicId: string;
  userId: string;
  identity: Identity;
  lang: string;
  isDm: boolean;
  parties: PartyData;
  records: CampaignCharacterRecord[];
  cards: ReadonlyMap<string, CardSummary>;
  /** NPCs the caller knows; members that are neither a character nor a known NPC are hidden NPCs */
  npcs: readonly NpcSummary[];
  /** Display names of the members by user id */
  memberNames: ReadonlyMap<string, string>;
  /** DM roles: characters that wait for them, with what the tag says */
  waiting?: ReadonlyMap<string, 'pending' | 'changed'>;
  /** Rules content, for the names of items in party storages */
  sources: ContentSource[];
  /** Which papers may lie in the chests, and where mentions on them lead */
  modules: CampaignModules;
  /** Which parties to show; new parties get this cast */
  cast: PartyCast;
  /** DM roles: what waits for them about a player character, below its row */
  pointsOf: ((characterId: string, asksToJoin: boolean) => ReactNode) | null;
  /** Reloads the characters after a handover or a reserve change */
  onChanged: () => void;
  dictionary: TranslationDictionary;
}

/** Select value for "no leader" (ids are never empty) */
const NO_LEADER = 'none';
const NOT_VOTED = '';

export default function PartyRoster(props: PartyRosterProps) {
  const { campaignId, isDm, parties, records, cards, dictionary } = props;
  const t = dictionary.roster;
  const p = dictionary.parties;
  const { roster, reload } = useRoster(campaignId);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  /** Open inline panel of a party: its form, or adding characters */
  const [panel, setPanel] = useState<{ kind: 'create' } | { kind: 'edit' | 'add'; partyId: string } | null>(null);

  const byId = new Map(records.map((record) => [record.id, record]));
  const npcById = new Map(props.npcs.map((npc) => [npc.id, npc]));
  // Every party member that isn't a player character is an NPC (hidden ones included)
  const npcIds = new Set(parties.memberships.map((row) => row.characterId).filter((id) => !byId.has(id)));
  // Own characters, and NPCs the caller plays: their storage actions and leadership
  const own = new Set([
    ...records.filter((record) => record.owner.id === props.userId).map((record) => record.id),
    ...props.npcs.filter((npc) => npc.controllerId === props.userId).map((npc) => npc.id),
  ]);
  const readName = (id: string) => cards.get(id)?.name ?? npcById.get(id)?.name ?? null;
  const nameOf = (id: string) => readName(id) ?? (byId.has(id) ? t.unknownCharacter : dictionary.npcs.unknown);
  const partyName = (party: OpenParty) => parties.nameOf(party.name);
  const menu = useCharacterMenu({
    campaignId,
    campaignPublicId: props.campaignPublicId,
    identity: props.identity,
    isDm,
    parties,
    roster,
    npcIds,
    own,
    nameOf: readName,
    onRosterChanged: reload,
    onChanged: props.onChanged,
    lang: props.lang,
    dictionary,
  });

  /** Runs an action with a busy marker and a toast; reloads parties and roster */
  const run = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await work();
      showToast(done);
      parties.reload();
      reload();
    } catch (err) {
      if (err instanceof AlreadyDecidedError) {
        showToast(dictionary.ui.alreadyDecided, 'info');
        parties.reload();
        return;
      }
      console.error('[roster] Action failed:', err);
      showToast(t.failed, 'danger');
    } finally {
      setBusy(null);
    }
  };
  const change = (key: string, action: RosterAction, done: string) => run(key, () => changeRoster(campaignId, action), done);

  const characterLine = (characterId: string, membership: PartyMembership, party: OpenParty) => {
    const record = byId.get(characterId);
    const card = cards.get(characterId);
    const inactive = isCharacterInactive(roster, characterId);
    const leader = settingsOf(roster, party.id)?.leaderCharacterId === characterId;
    const isNpc = npcIds.has(characterId);
    const npc = isNpc ? (npcById.get(characterId) ?? null) : null;
    const key = `${party.id}:${characterId}`;
    const name = nameOf(characterId);
    const approval = props.waiting?.get(characterId);
    // The row opens the sheet; an NPC the caller can't read has none
    const href = record ? sheetHrefs([record], props.userId, props.campaignPublicId).get(record.id) : npc?.name ? npcPath(props.campaignPublicId, npc.publicId) : undefined;
    const target: MenuCharacter = {
      id: characterId,
      publicId: record?.publicId ?? npc?.publicId ?? '',
      name,
      npc: isNpc,
      mine: own.has(characterId),
      reserve: record?.reserve === true,
      passable: record !== undefined && record.owner.id === props.userId && record.status === 'complete' && !record.handoverPending,
    };
    const items = menu.items(key, target, party.id);
    if (isDm && membership.status === 'requested') {
      items.unshift({ id: 'accept', label: t.acceptRequest, icon: 'check', onSelect: () => void run(key, () => acceptPartyRequest(campaignId, party.id, characterId), formatMessage(p.accepted, { party: partyName(party) })) });
    }
    const playedBy = (id: string) => formatMessage(t.playedBy, { player: props.memberNames.get(id) || t.unknownPlayer });
    const level = (value: number | null | undefined) => (value ? formatMessage(dictionary.characters.card.level, { level: value }) : null);
    const facts = isNpc
      ? [
          dictionary.npcs.npcLabel,
          npc?.role,
          level(npc?.level),
          // A hidden NPC shows nothing beyond being one
          npc?.name ? (npc.controllerId ? playedBy(npc.controllerId) : t.withDm) : null,
          isDm && npc && !npc.revealed ? t.hidden : null,
        ]
      : [card?.classLabel, level(card?.level), record ? (record.reserve ? dictionary.characters.handover.reserveTag : playedBy(record.owner.id)) : null];

    return (
      <li key={key} className="space-y-2 py-0.5">
        <div className={`realm-row-link ${inactive ? 'opacity-60' : ''}`}>
          <CharacterAvatar portrait={(isNpc ? npc?.portrait : card?.portrait) ?? null} art={isNpc ? npc?.art : card?.art} />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
              {leader && <Icon name="flag" className="text-accent" label={t.leader} />}
              {href ? (
                <a href={href} className="realm-row-link__open" title={formatMessage(isNpc ? t.npcOpen : dictionary.characters.card.openNamed, isNpc ? { character: name } : { name })}>
                  {name}
                </a>
              ) : (
                name
              )}
              {inactive && <Tag variant="neutral">{t.inactive}</Tag>}
              {membership.status === 'requested' && <Tag variant="warning">{p.requested}</Tag>}
              {approval && <Tag variant="warning">{dictionary.characters.review.status[approval]}</Tag>}
            </p>
            <p className="text-xs text-fg-muted">{facts.filter(Boolean).join(' · ')}</p>
          </div>
          <div className="realm-row-link__menu shrink-0">
            <ActionMenu label={formatMessage(t.characterActions, { character: name })} items={items} busy={busy === key} />
          </div>
        </div>
        {!isNpc && props.pointsOf?.(characterId, membership.status === 'requested')}
        {menu.panel(key, target, party.id)}
      </li>
    );
  };

  const partyCard = (party: OpenParty) => {
    const members = parties.memberships.filter((row) => row.partyId === party.id);
    const settings = settingsOf(roster, party.id);
    const inactive = isPartyInactive(roster, party.id);
    const tally = tallyParty(party.id, parties.memberships, roster, npcIds);
    const leader = settings?.leaderCharacterId ?? null;
    const eligible = eligibleOf(party.id, parties.memberships, roster, npcIds);
    const voters = eligible.filter((id) => own.has(id));
    const ownActive = members.filter((row) => row.status === 'active' && own.has(row.characterId)).map((row) => row.characterId);
    const name = partyName(party);
    const key = `party:${party.id}`;
    const description = parties.nameOf(party.description);

    const items: ActionMenuItem[] = [];
    if (isDm) {
      items.push(
        { id: 'edit', label: p.rename, icon: 'pencil', onSelect: () => setPanel({ kind: 'edit', partyId: party.id }) },
        { id: 'add', label: t.addCharacters, icon: 'plus', onSelect: () => setPanel({ kind: 'add', partyId: party.id }) },
      );
      if (leader) items.push({ id: 'unlead', label: t.removeLeader, icon: 'flag', onSelect: () => void change(key, { action: 'appoint', partyId: party.id, characterId: null }, t.leaderRemoved) });
      items.push(
        inactive
          ? { id: 'active', label: t.setActive, icon: 'circle-play', onSelect: () => void change(key, { action: 'partyInactive', partyId: party.id, inactive: false }, formatMessage(t.partyActivated, { party: name })) }
          : { id: 'inactive', label: t.setInactive, icon: 'circle-pause', onSelect: () => void change(key, { action: 'partyInactive', partyId: party.id, inactive: true }, formatMessage(t.partyDeactivated, { party: name })) },
        {
          id: 'dissolve',
          label: p.dissolve,
          icon: 'trash',
          tone: 'danger',
          onSelect: () => setConfirm({ key, text: formatMessage(t.dissolveConfirm, { party: name }), label: p.dissolve, run: () => run(key, () => dissolveParty(campaignId, props.identity, party), p.dissolved) }),
        },
      );
    }

    return (
      <li
        key={party.id}
        id={partyAnchor(party.id)}
        ref={scrollToLinked}
        className={`scroll-mt-24 rounded-xl border bg-surface p-4 space-y-3 ${inactive ? 'border-line-subtle opacity-75' : 'border-line'}`}
      >
        {party.picture && <PartyBand picture={party.picture} />}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="flex flex-wrap items-center gap-2 font-serif text-base font-bold text-heading">
              <Icon name="users" className="text-accent" />
              {name}
              {inactive && <Tag variant="neutral">{t.inactive}</Tag>}
            </h3>
            {description && <p className="text-xs text-fg-muted">{description}</p>}
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-fg-secondary">
              <Icon name="flag" className={leader ? 'text-accent' : 'text-fg-faint'} />
              {leader ? formatMessage(settings?.leaderSource === 'dm' ? t.leaderAppointed : t.leaderElected, { character: nameOf(leader) }) : t.noLeader}
              {tally.eligible > 0 && <span className="text-fg-muted">· {formatMessage(leader ? t.votesToRemove : t.votesNeeded, { needed: tally.needed, eligible: tally.eligible })}</span>}
            </p>
            {settings?.deputyCharacterId && (
              <p className="flex items-start gap-x-2 text-xs text-fg-secondary">
                <Icon name="shield" className="mt-0.5 shrink-0 text-fg-muted" />
                {formatMessage(t.deputy, { character: nameOf(settings.deputyCharacterId) })}
              </p>
            )}
          </div>
          <ActionMenu label={formatMessage(t.partyActions, { party: name })} items={items} busy={busy === key} />
        </div>

        {confirm?.key === key && <ConfirmBar confirm={confirm} onClose={() => setConfirm(null)} cancel={t.cancel} />}
        {panel?.kind === 'edit' && panel.partyId === party.id && (
          <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3">
            <PartyForm campaignId={campaignId} identity={props.identity} locale={props.lang} party={party} data={parties} dictionary={dictionary} onDone={() => setPanel(null)} />
          </div>
        )}
        {panel?.kind === 'add' && panel.partyId === party.id && (
          <AddPanel
            campaignId={campaignId}
            party={party}
            candidates={[...records.map((record) => record.id), ...props.npcs.filter((entry) => entry.name !== null).map((entry) => entry.id)].filter(
              (id) => !members.some((row) => row.characterId === id) && !isCharacterInactive(roster, id),
            )}
            nameOf={nameOf}
            parties={parties}
            labels={t}
            onDone={() => setPanel(null)}
          />
        )}

        {members.length === 0 ? (
          <p className="text-xs text-fg-muted">{p.filterEmpty}</p>
        ) : (
          <ul className="divide-y divide-line-subtle">{members.map((row) => characterLine(row.characterId, row, party))}</ul>
        )}

        {(isDm || ownActive.length > 0) && (
          <PartyStorage
            campaignId={campaignId}
            campaignPublicId={props.campaignPublicId}
            identity={props.identity}
            partyId={party.id}
            isDm={isDm}
            isLeader={leader !== null && own.has(leader)}
            ownCharacters={ownActive.map((id) => ({ id, name: nameOf(id) }))}
            nameOf={nameOf}
            sources={props.sources}
            modules={props.modules}
            dictionary={dictionary}
            lang={props.lang as Locale}
          />
        )}

        {/* Each of the caller's characters in the party has one vote */}
        {!inactive && voters.length > 0 && eligible.length > 1 && (
          <div className="space-y-2 rounded-lg border border-line-subtle bg-surface-sunken p-3">
            <p className="flex items-center gap-2 text-xs font-semibold text-fg-secondary">
              <Icon name="vote" />
              {t.voteHeading}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {voters.map((voter) => {
                const current = voteOf(roster, party.id, voter);
                const value = current === undefined ? NOT_VOTED : (current ?? NO_LEADER);
                return (
                  <SelectField
                    key={voter}
                    label={formatMessage(t.voteAs, { character: nameOf(voter) })}
                    value={value}
                    disabled={busy === `vote:${party.id}:${voter}`}
                    options={[
                      { value: NOT_VOTED, label: t.notVoted },
                      ...eligible.map((id) => ({ value: id, label: formatMessage(t.voteFor, { character: nameOf(id), count: tally.counts.get(id) ?? 0 }) })),
                      { value: NO_LEADER, label: formatMessage(t.voteNone, { count: tally.counts.get('') ?? 0 }) },
                    ]}
                    onChange={(next) =>
                      void change(
                        `vote:${party.id}:${voter}`,
                        next === NOT_VOTED
                          ? { action: 'withdrawVote', partyId: party.id, voterCharacterId: voter }
                          : { action: 'vote', partyId: party.id, voterCharacterId: voter, choiceCharacterId: next === NO_LEADER ? null : next },
                        t.voted,
                      )
                    }
                  />
                );
              })}
            </div>
            <p className="text-2xs text-fg-muted">{t.voteHint}</p>
          </div>
        )}
      </li>
    );
  };

  const shown = parties.parties.filter((party) => party.cast === props.cast);
  const headingId = `roster-parties-${props.cast}`;

  return (
    <section className="space-y-3" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="font-serif text-lg font-bold text-heading">
          {p.heading}
        </h2>
        {isDm && panel?.kind !== 'create' && (
          <Button variant="secondary" size="sm" icon="plus" onClick={() => setPanel({ kind: 'create' })}>
            {p.create}
          </Button>
        )}
      </div>
      {panel?.kind === 'create' && (
        <div className="rounded-xl border border-line-subtle bg-surface-sunken p-4">
          <PartyForm campaignId={campaignId} identity={props.identity} locale={props.lang} party={null} cast={props.cast} data={parties} dictionary={dictionary} onDone={() => setPanel(null)} />
        </div>
      )}
      {!parties.ready && !parties.failed && <Icon name="loader" className="animate-spin text-accent" />}
      {parties.ready && shown.length === 0 && <p className="text-sm text-fg-muted">{isDm ? t.noPartiesDm : p.noParties}</p>}
      {shown.length > 0 && <ul className="grid gap-4 xl:grid-cols-2">{shown.map(partyCard)}</ul>}
      {menu.dialogs}
    </section>
  );
}

/** The picture above a party's card; fades into the card, and shows nothing when it can't be read */
function PartyBand({ picture }: { picture: PartyPicture }) {
  const url = useWikiImage(picture);
  if (url === null) return null;
  return <div className="realm-party-band">{url && <img src={url} alt="" style={cropFrameStyle(picture.crop)} />}</div>;
}

/** DM roles add several characters to a party at once */
function AddPanel({
  campaignId,
  party,
  candidates,
  nameOf,
  parties,
  labels,
  onDone,
}: {
  campaignId: string;
  party: OpenParty;
  /** Character and NPC ids */
  candidates: string[];
  nameOf: (id: string) => string;
  parties: PartyData;
  labels: TranslationDictionary['roster'];
  onDone: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      for (const id of selected) await joinParty(campaignId, party.id, id);
      showToast(formatMessage(labels.charactersAdded, { count: selected.length }));
      parties.reload();
      onDone();
    } catch (err) {
      console.error('[roster] Adding characters failed:', err);
      showToast(labels.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-3">
      <p className="text-xs font-semibold text-fg-secondary">{labels.addCharacters}</p>
      {candidates.length === 0 ? (
        <p className="text-xs text-fg-muted">{labels.noCandidates}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {candidates.map((candidate) => (
            <Checkbox
              key={candidate}
              label={nameOf(candidate)}
              checked={selected.includes(candidate)}
              onChange={(on) => setSelected((current) => (on ? [...current, candidate] : current.filter((id) => id !== candidate)))}
            />
          ))}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone}>
          {labels.cancel}
        </Button>
        <Button variant="primary" size="sm" icon="plus" busy={busy} disabled={selected.length === 0} onClick={() => void add()}>
          {labels.addSelected}
        </Button>
      </div>
    </div>
  );
}
