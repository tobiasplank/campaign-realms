/**
 * Adventuring parties with their characters and players (plan
 * documentation/20261211_plan_campaign_dashboard_modules.md, section 3).
 *
 * Every member sees every party, its leader, the vote and which player plays
 * which character. Three-dot menus offer what the caller may do: DM roles
 * manage parties, characters, leaders and the inactive state; players manage
 * their own characters and vote for a leader.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import Icon from '../../base/Icon';
import SelectField from '../../base/SelectField';
import Tag from '../../base/Tag';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import HandoverDialog, { changeReserve } from '../../character/HandoverDialog';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CardSummary } from '../../../lib/campaign/characterCards';
import { acceptPartyRequest, joinParty, leaveParty, type OpenParty, type PartyMembership } from '../../../lib/campaign/parties';
import {
  changeRoster,
  EMPTY_ROSTER,
  eligibleOf,
  fetchRoster,
  isCharacterInactive,
  isPartyInactive,
  settingsOf,
  tallyParty,
  voteOf,
  type Roster,
  type RosterAction,
} from '../../../lib/campaign/roster';
import { characterPath, campaignCharacterPath } from '../../../lib/characters/paths';
import { campaignPlayersPath, characterReviewPath } from '../../../lib/campaign/dashboard';
import type { NpcSummary } from './useNpcSummaries';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { scrollBehavior } from '../../../lib/ui/motion';
import { dissolveParty, PartyForm, type PartyData } from '../workspace/CampaignParties';
import PartyStorage from '../distribution/PartyStorage';
import { partyAnchor } from '../../../lib/campaign/dashboard';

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
import type { Locale } from '../../../i18n';
import type { PartyCast } from '../../../lib/campaignContent/payload';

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
  /** Rules content, for the names of items in party storages */
  sources: ContentSource[];
  /** Which parties to show; new parties get this cast */
  cast: PartyCast;
  /** Reloads the characters after a handover or a reserve change */
  onChanged: () => void;
  dictionary: TranslationDictionary;
}

const ROSTER_TABLES = ['campaign_party_settings', 'campaign_party_votes', 'campaign_inactive_characters', 'campaign_party_members'] as const;
/** Select value for "no leader" (ids are never empty) */
const NO_LEADER = 'none';
const NOT_VOTED = '';

/** Roster state with live updates */
function useRoster(campaignId: string): { roster: Roster; reload: () => void } {
  const [roster, setRoster] = useState<Roster>(EMPTY_ROSTER);
  const [run, setRun] = useState(0);
  useEffect(() => {
    let active = true;
    fetchRoster(campaignId)
      .then((next) => active && setRoster(next))
      .catch((err) => console.error('[roster] Loading failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, run]);
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, ROSTER_TABLES, reload, { throttleMs: 500 });
  return { roster, reload };
}

/** A pending confirmation below a card: what happens and the action */
interface Confirmation {
  key: string;
  text: string;
  label: string;
  run: () => Promise<void>;
}

export default function PartyRoster(props: PartyRosterProps) {
  const { campaignId, isDm, parties, records, cards, dictionary } = props;
  const t = dictionary.roster;
  const p = dictionary.parties;
  const { roster, reload } = useRoster(campaignId);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  /** Open inline panel: party form, add characters, assign parties */
  const [handingOver, setHandingOver] = useState<string | null>(null);
  const h = dictionary.characters.handover;
  const [panel, setPanel] = useState<{ kind: 'create' } | { kind: 'edit' | 'add'; partyId: string } | { kind: 'assign'; characterId: string } | null>(null);

  const byId = new Map(records.map((record) => [record.id, record]));
  const npcById = new Map(props.npcs.map((npc) => [npc.id, npc]));
  // Every party member that isn't a player character is an NPC (hidden ones included)
  const npcIds = new Set(parties.memberships.map((row) => row.characterId).filter((id) => !byId.has(id)));
  // Own characters, and NPCs the caller plays: their storage actions and leadership
  const own = new Set([
    ...records.filter((record) => record.owner.id === props.userId).map((record) => record.id),
    ...props.npcs.filter((npc) => npc.controllerId === props.userId).map((npc) => npc.id),
  ]);
  const nameOf = (id: string) => cards.get(id)?.name ?? npcById.get(id)?.name ?? (byId.has(id) ? t.unknownCharacter : dictionary.npcs.unknown);
  const partyName = (party: OpenParty) => parties.nameOf(party.name);

  /** Runs an action with a busy marker and a toast; reloads parties and roster */
  const run = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await work();
      showToast(done);
      parties.reload();
      reload();
    } catch (err) {
      console.error('[roster] Action failed:', err);
      showToast(t.failed, 'danger');
    } finally {
      setBusy(null);
    }
  };
  const change = (key: string, action: RosterAction, done: string) => run(key, () => changeRoster(campaignId, action), done);

  const characterLine = (characterId: string, membership: PartyMembership | null, party: OpenParty | null) => {
    const record = byId.get(characterId);
    const card = cards.get(characterId);
    const mine = own.has(characterId);
    const inactive = isCharacterInactive(roster, characterId);
    const partySettings = party ? settingsOf(roster, party.id) : null;
    const leader = partySettings?.leaderCharacterId === characterId;
    const deputy = partySettings?.deputyCharacterId === characterId;
    const leadsParty = partySettings?.leaderCharacterId ? own.has(partySettings.leaderCharacterId) : false;
    const npc = npcIds.has(characterId) ? (npcById.get(characterId) ?? null) : null;
    const isNpc = npcIds.has(characterId);
    // NPCs don't vote; DM roles may still appoint an active NPC member
    const eligible = party
      ? isNpc
        ? membership?.status === 'active' && !inactive
        : eligibleOf(party.id, parties.memberships, roster, npcIds).includes(characterId)
      : false;
    const key = `${party?.id ?? 'none'}:${characterId}`;
    const name = nameOf(characterId);

    const items: ActionMenuItem[] = [];
    if (npc?.name !== undefined && npc?.name !== null) {
      items.push({ id: 'open', label: dictionary.npcs.open, icon: 'eye', href: `${campaignPlayersPath(props.campaignPublicId)}/npcs/${npc.publicId}` });
    }
    if (record) {
      items.push({
        id: 'open',
        label: mine ? t.openSheet : t.viewCharacter,
        icon: 'eye',
        href: mine ? characterPath(record.publicId) : campaignCharacterPath(props.campaignPublicId, record.publicId),
      });
      if (isDm && !mine) items.push({ id: 'propose', label: t.propose, icon: 'pencil', href: characterReviewPath(props.campaignPublicId, record.publicId) });
    }
    if (party && membership) {
      if (isDm && membership.status === 'requested') {
        items.push({ id: 'accept', label: t.acceptRequest, icon: 'check', onSelect: () => void run(key, () => acceptPartyRequest(campaignId, party.id, characterId), formatMessage(p.accepted, { party: partyName(party) })) });
      }
      if (isDm && eligible && !leader) {
        items.push({ id: 'lead', label: t.appoint, icon: 'crown', onSelect: () => void change(key, { action: 'appoint', partyId: party.id, characterId }, formatMessage(t.appointed, { character: name })) });
      }
      // The deputy acts for the party when the leader is away (quest acceptance)
      if ((isDm || leadsParty) && eligible && !leader && !deputy) {
        items.push({ id: 'deputy', label: t.appointDeputy, icon: 'shield', onSelect: () => void change(key, { action: 'deputy', partyId: party.id, characterId }, formatMessage(t.deputyAppointed, { character: name })) });
      }
      if ((isDm || leadsParty) && deputy) {
        items.push({ id: 'undeputy', label: t.removeDeputy, icon: 'shield', onSelect: () => void change(key, { action: 'deputy', partyId: party.id, characterId: null }, t.deputyRemoved) });
      }
      if (isDm || (mine && !isNpc)) {
        const label = membership.status === 'requested' && !isDm ? t.withdrawRequest : t.removeFromParty;
        items.push({
          id: 'leave',
          label,
          icon: 'user-minus',
          tone: 'danger',
          onSelect: () =>
            setConfirm({
              key,
              text: formatMessage(t.removeFromPartyConfirm, { character: name, party: partyName(party) }),
              label,
              run: () => run(key, () => leaveParty(campaignId, party.id, characterId), formatMessage(p.left, { party: partyName(party) })),
            }),
        });
      }
    }
    if (isDm || (mine && !isNpc)) items.push({ id: 'assign', label: t.manageParties, icon: 'flag', onSelect: () => setPanel({ kind: 'assign', characterId }) });
    if (isDm) {
      items.push(
        inactive
          ? { id: 'active', label: t.setActive, icon: 'circle-play', onSelect: () => void change(key, { action: 'characterInactive', characterId, inactive: false }, formatMessage(t.characterActivated, { character: name })) }
          : { id: 'inactive', label: t.setInactive, icon: 'circle-pause', onSelect: () => void change(key, { action: 'characterInactive', characterId, inactive: true }, formatMessage(t.characterDeactivated, { character: name })) },
      );
      // Leaving the campaign needs the owner's grants handled; the character page does that
      if (record && !mine) items.push({ id: 'remove', label: t.removeFromCampaign, icon: 'log-out', tone: 'danger', href: campaignCharacterPath(props.campaignPublicId, record.publicId) });
      // DM roles hand their own characters to players or park them in reserve
      if (record && record.owner.id === props.userId && record.status === 'complete' && !record.handoverPending) {
        items.push({ id: 'handover', label: h.menuHandOver, icon: 'user-check', onSelect: () => setHandingOver(record.id) });
        items.push({ id: 'reserve', label: record.reserve ? h.menuUnreserve : h.menuReserve, icon: 'reserve', onSelect: () => void changeReserve(record.id, campaignId, !record.reserve, h, props.onChanged) });
      }
    }

    return (
      <li key={key} className={`flex flex-wrap items-center gap-3 py-2.5 ${inactive ? 'opacity-60' : ''}`}>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
            {leader && <Icon name="crown" className="text-gold" label={t.leader} />}
            {name}
            {inactive && <Tag variant="neutral">{t.inactive}</Tag>}
            {membership?.status === 'requested' && <Tag variant="warning">{p.requested}</Tag>}
          </p>
          <p className="text-xs text-fg-muted">
            {(isNpc
              ? [
                  dictionary.npcs.npcLabel,
                  npc?.role,
                  // A hidden NPC shows nothing beyond being one
                  npc?.name ? (npc.controllerId ? formatMessage(t.playedBy, { player: props.memberNames.get(npc.controllerId) || t.unknownPlayer }) : dictionary.npcs.withDm) : null,
                ]
              : [card?.classLabel, card ? formatMessage(dictionary.characters.card.level, { level: card.level }) : null, record ? (record.reserve ? h.reserveTag : formatMessage(t.playedBy, { player: props.memberNames.get(record.owner.id) || t.unknownPlayer })) : null]
            )
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <ActionMenu label={formatMessage(t.characterActions, { character: name })} items={items} busy={busy === key} />
        {confirm?.key === key && <ConfirmBar confirm={confirm} onClose={() => setConfirm(null)} cancel={t.cancel} />}
        {panel?.kind === 'assign' && panel.characterId === characterId && (
          <div className="w-full rounded-lg border border-line-subtle bg-surface-sunken p-3">
            <AssignPanel campaignId={campaignId} characterId={characterId} isDm={isDm} parties={parties} labels={p} onDone={() => setPanel(null)} close={t.close} />
          </div>
        )}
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
      if (leader) items.push({ id: 'unlead', label: t.removeLeader, icon: 'crown', onSelect: () => void change(key, { action: 'appoint', partyId: party.id, characterId: null }, t.leaderRemoved) });
      items.push(
        inactive
          ? { id: 'active', label: t.setActive, icon: 'circle-play', onSelect: () => void change(key, { action: 'partyInactive', partyId: party.id, inactive: false }, formatMessage(t.partyActivated, { party: name })) }
          : { id: 'inactive', label: t.setInactive, icon: 'circle-pause', onSelect: () => void change(key, { action: 'partyInactive', partyId: party.id, inactive: true }, formatMessage(t.partyDeactivated, { party: name })) },
        {
          id: 'dissolve',
          label: p.dissolve,
          icon: 'trash',
          tone: 'danger',
          onSelect: () => setConfirm({ key, text: formatMessage(t.dissolveConfirm, { party: name }), label: p.dissolve, run: () => run(key, () => dissolveParty(campaignId, props.identity, party.id), p.dissolved) }),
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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="flex flex-wrap items-center gap-2 font-serif text-base font-bold text-heading">
              <Icon name="flag" className="text-accent" />
              {name}
              {inactive && <Tag variant="neutral">{t.inactive}</Tag>}
            </h3>
            {description && <p className="text-xs text-fg-muted">{description}</p>}
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-fg-secondary">
              <Icon name="crown" className={leader ? 'text-gold' : 'text-fg-faint'} />
              {leader ? formatMessage(settings?.leaderSource === 'dm' ? t.leaderAppointed : t.leaderElected, { character: nameOf(leader) }) : t.noLeader}
              {tally.eligible > 0 && <span className="text-fg-muted">· {formatMessage(leader ? t.votesToRemove : t.votesNeeded, { needed: tally.needed, eligible: tally.eligible })}</span>}
            </p>
            {settings?.deputyCharacterId && (
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-fg-secondary">
                <Icon name="shield" className="text-fg-muted" />
                {formatMessage(t.deputy, { character: nameOf(settings.deputyCharacterId) })}
              </p>
            )}
          </div>
          <ActionMenu label={formatMessage(t.partyActions, { party: name })} items={items} busy={busy === key} />
        </div>

        {confirm?.key === key && <ConfirmBar confirm={confirm} onClose={() => setConfirm(null)} cancel={t.cancel} />}
        {panel?.kind === 'edit' && panel.partyId === party.id && (
          <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3">
            <PartyForm campaignId={campaignId} identity={props.identity} locale={props.lang} party={party} data={parties} labels={p} onDone={() => setPanel(null)} />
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
          <PartyForm campaignId={campaignId} identity={props.identity} locale={props.lang} party={null} cast={props.cast} data={parties} labels={p} onDone={() => setPanel(null)} />
        </div>
      )}
      {!parties.ready && !parties.failed && <Icon name="loader" className="animate-spin text-accent" />}
      {parties.ready && shown.length === 0 && <p className="text-sm text-fg-muted">{isDm ? t.noPartiesDm : p.noParties}</p>}
      {shown.length > 0 && <ul className="grid gap-4 xl:grid-cols-2">{shown.map(partyCard)}</ul>}
      <HandoverDialog characterId={handingOver} onClose={() => setHandingOver(null)} identity={props.identity} campaignId={campaignId} onDone={props.onChanged} dictionary={dictionary} />
    </section>
  );
}

function ConfirmBar({ confirm, onClose, cancel }: { confirm: Confirmation; onClose: () => void; cancel: string }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-line bg-danger-surface p-3" role="alertdialog" aria-label={confirm.text}>
      <p className="text-sm text-fg">{confirm.text}</p>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>
          {cancel}
        </Button>
        <Button
          variant="danger"
          size="sm"
          onClick={() => {
            onClose();
            void confirm.run();
          }}
        >
          {confirm.label}
        </Button>
      </div>
    </div>
  );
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

/** Join and leave parties for one character, with a close button */
function AssignPanel({
  campaignId,
  characterId,
  isDm,
  parties,
  labels,
  onDone,
  close,
}: {
  campaignId: string;
  characterId: string;
  isDm: boolean;
  parties: PartyData;
  labels: TranslationDictionary['parties'];
  onDone: () => void;
  close: ReactNode;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const status = new Map(parties.memberships.filter((row) => row.characterId === characterId).map((row) => [row.partyId, row.status]));
  const toggle = async (party: OpenParty, on: boolean) => {
    setBusy(party.id);
    const name = parties.nameOf(party.name);
    try {
      if (on) {
        const row = await joinParty(campaignId, party.id, characterId);
        showToast(formatMessage(row.status === 'active' ? labels.added : labels.requestSent, { party: name }));
      } else {
        await leaveParty(campaignId, party.id, characterId);
        showToast(formatMessage(labels.left, { party: name }));
      }
      parties.reload();
    } catch (err) {
      console.error('[roster] Changing a membership failed:', err);
      showToast(labels.failed, 'danger');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg-secondary">{labels.assign}</p>
        <Button variant="ghost" size="sm" icon="close" onClick={onDone}>
          {close}
        </Button>
      </div>
      {parties.parties.length === 0 ? (
        <p className="text-xs text-fg-muted">{isDm ? labels.noPartiesDm : labels.noParties}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {parties.parties.map((party) => (
            <Checkbox
              key={party.id}
              label={`${parties.nameOf(party.name)}${status.get(party.id) === 'requested' ? ` (${labels.requestedShort})` : ''}`}
              checked={status.has(party.id)}
              disabled={busy === party.id}
              onChange={(on) => void toggle(party, on)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
