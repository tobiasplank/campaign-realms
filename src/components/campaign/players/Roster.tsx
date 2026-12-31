/**
 * Characters or NPCs of the campaign by party (plan
 * documentation/20261211_plan_campaign_dashboard_modules.md, section 3;
 * redesign, stage 9): every active party with its members, then who travels
 * with a party of the other page, who is in no party, and folded at the end what a DM role set inactive.
 *
 * Every member sees every party, its leader and which player plays which
 * character. A party may hold both, whatever its cast.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import { LoadingNote } from '../../base/Placeholder';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import type { CardSummary } from '../../../lib/campaign/characterCards';
import type { PartyCast } from '../../../lib/campaign/party';
import { outsideParties, type OpenParty } from '../../../lib/campaign/parties';
import { npcPath } from '../../../lib/campaign/paths';
import { isCharacterInactive, isPartyInactive, settingsOf } from '../../../lib/campaign/roster';
import { sheetHrefs } from '../../../lib/characters/paths';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { Identity } from '../../../lib/crypto/identity';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import { formatMessage } from '../../../lib/ui/format';
import type { CampaignModules } from '../../../types/database.types';
import { PartyForm } from '../workspace/CampaignParties';
import type { PartyData } from '../workspace/usePartyData';
import { useCharacterMenu, type MenuCharacter } from './CharacterMenu';
import PartyBlock, { type PartyContext } from './PartyBlock';
import PersonTiles, { type Person, type PersonColumns } from './PersonTiles';
import type { NpcSummary } from './useNpcs';
import { useRoster } from './useRoster';
import type { OverviewView } from './ViewToggle';

import '../../../styles/campaign.css';

export interface RosterShared {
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
  modules: CampaignModules;
  dictionary: TranslationDictionary;
  /** Reloads the characters after a handover or a reserve change */
  onChanged: () => void;
}

interface RosterProps extends RosterShared {
  /** Which parties to show; new parties get this cast */
  cast: PartyCast;
  view: OverviewView;
  shape: 'portrait' | 'wide';
  columns: PersonColumns;
  /** What the page adds to a character: its state, its actions, entries of its menu */
  adds: (id: string) => (Partial<Person> & { items?: ActionMenuItem[] }) | null;
  /** What a character without a party asks for */
  asks?: (id: string) => Partial<Person> | null;
  /** The search; parties without a hit are left out */
  matches?: (person: Person) => boolean;
  /** The window for a new party is open */
  creating: boolean;
  onCreated: () => void;
  withoutParty: string;
  /** Heads those who are only in parties of the other cast, each with the names of these parties */
  elsewhere: string;
  empty: ReactNode;
  noMatches?: string;
}

export default function Roster({ cast, view, shape, columns, adds, asks, matches, creating, onCreated, withoutParty, elsewhere, empty, noMatches, ...props }: RosterProps) {
  const { campaignId, campaignPublicId, userId, identity, isDm, parties, records, cards, dictionary } = props;
  const t = dictionary.roster;
  const p = dictionary.parties;
  const { roster, settled, reload } = useRoster(campaignId);
  const [showsInactive, setShowsInactive] = useState(false);

  const byId = new Map(records.map((record) => [record.id, record]));
  const npcById = new Map(props.npcs.map((npc) => [npc.id, npc]));
  // Every party member that isn't a player character is an NPC (hidden ones included)
  const npcIds = new Set([...parties.memberships.map((row) => row.characterId), ...npcById.keys()].filter((id) => !byId.has(id)));
  // Own characters, and NPCs the caller plays: their storage actions and leadership
  const own = new Set([...records.filter((record) => record.owner.id === userId).map((record) => record.id), ...props.npcs.filter((npc) => npc.controllerId === userId).map((npc) => npc.id)]);
  const readName = (id: string) => cards.get(id)?.name ?? npcById.get(id)?.name ?? null;
  const nameOf = (id: string) => readName(id) || (byId.has(id) ? dictionary.characters.card.unnamed : npcById.get(id)?.name === '' ? dictionary.npcs.unnamed : dictionary.npcs.unknown);
  const hrefs = sheetHrefs(records, userId, campaignPublicId);
  const menu = useCharacterMenu({ campaignId, campaignPublicId, identity, isDm, parties, roster, npcIds, own, nameOf: readName, onRosterChanged: reload, onChanged: props.onChanged, lang: props.lang, dictionary });

  const person = (id: string, party?: OpenParty): Person => {
    const record = byId.get(id);
    const card = cards.get(id);
    const npc = npcById.get(id);
    const name = nameOf(id);
    const target: MenuCharacter = {
      id,
      publicId: record?.publicId ?? npc?.publicId ?? '',
      name,
      npc: !record,
      mine: own.has(id),
      reserve: record?.reserve === true,
      passable: record !== undefined && record.owner.id === userId && record.status === 'complete' && !record.handoverPending,
    };
    const { items = [], ...added } = adds(id) ?? {};
    const asked = party ? null : asks?.(id);
    const settings = party ? settingsOf(roster, party.id) : null;
    const role = settings?.leaderCharacterId === id ? t.roleLeader : settings?.deputyCharacterId === id ? t.roleDeputy : null;
    // Several classes name their levels themselves ("Kämpfer 3 / Magier 2")
    const levelled = (label: string | undefined, level: number | null | undefined) => (label && level && !/\d$/.test(label) ? formatMessage(dictionary.players.classLevel, { class: label, level }) : label || undefined);
    // The own entries of an NPC come first, deleting it last
    const entries = menu.items(target, party?.id);
    const last = items.filter((item) => item.tone === 'danger');
    return {
      id,
      name,
      // An NPC the caller can't read has no page
      href: hrefs.get(id) ?? (npc && npc.name !== null ? npcPath(campaignPublicId, npc.publicId) : null),
      openLabel: formatMessage(record ? dictionary.characters.card.openNamed : t.npcOpen, record ? { name } : { character: name }),
      portrait: (record ? card?.portrait : npc?.portrait) ?? null,
      art: record ? card?.art : npc?.art,
      player: record ? (record.reserve ? dictionary.characters.handover.reserveTag : props.memberNames.get(record.owner.id) || t.unknownPlayer) : undefined,
      what: record ? levelled(card?.classLabel, card?.level) : npc?.level ? [npc.role, formatMessage(dictionary.characters.card.level, { level: npc.level })].filter(Boolean).join(', ') : npc?.role || undefined,
      menu: <ActionMenu label={formatMessage(t.characterActions, { character: name })} items={[...items.filter((item) => item.tone !== 'danger'), ...entries, ...last]} />,
      ...added,
      ...asked,
      role: asked?.role ?? (role || added.role ? [role, added.role].filter(Boolean).join(', ') : undefined),
    };
  };

  const everyone = [...records.map((record) => record.id), ...props.npcs.filter((entry) => entry.name !== null).map((entry) => entry.id)];
  const context: PartyContext = { campaignId, campaignPublicId, identity, lang: props.lang, isDm, parties, roster, onRosterChanged: reload, npcIds, own, everyone, nameOf, faceOf: (id) => (byId.has(id) ? cards.get(id) : npcById.get(id)), sources: props.sources, modules: props.modules, dictionary };

  if (!settled || !(parties.ready || parties.failed)) return <LoadingNote>{dictionary.players.loading}</LoadingNote>;

  const found = (list: Person[]) => (matches ? list.filter(matches) : list);
  const membersOf = (party: OpenParty, all: boolean) =>
    found(parties.memberships.filter((row) => row.partyId === party.id && row.status === 'active' && (all || !isCharacterInactive(roster, row.characterId))).map((row) => person(row.characterId, party)));
  const block = (party: OpenParty, all = false) => {
    const members = membersOf(party, all);
    if (matches && members.length === 0) return null;
    return (
      <PartyBlock key={party.id} party={party} context={context}>
        {members.length > 0 ? <PersonTiles people={members} view={view} shape={shape} columns={columns} /> : <p className="text-fg-secondary">{p.filterEmpty}</p>}
      </PartyBlock>
    );
  };

  // Players see no party of NPCs in which they know nobody
  const filled = new Set(parties.memberships.filter((row) => row.status === 'active').map((row) => row.partyId));
  const shown = parties.parties.filter((party) => party.cast === cast && (isDm || cast === 'pc' || filled.has(party.id)));
  const active = shown.filter((party) => !isPartyInactive(roster, party.id));
  const resting = shown.filter((party) => isPartyInactive(roster, party.id));
  const candidates = cast === 'pc' ? records.map(({ id }) => id) : props.npcs.map(({ id }) => id);
  const still = found(candidates.filter((id) => isCharacterInactive(roster, id)).map((id) => person(id)));
  const { loose, elsewhere: others } = outsideParties(
    candidates.filter((id) => !isCharacterInactive(roster, id)),
    parties.parties,
    parties.memberships,
    cast,
  );
  const travelling = found(
    others.map(({ id, parties: company }) => {
      const one = person(id, company[0]);
      const names = new Intl.ListFormat(props.lang).format(company.map((party) => parties.nameOf(party.name)));
      return { ...one, what: [one.what, formatMessage(t.travelsWith, { parties: names })].filter(Boolean).join(' · ') };
    }),
  );
  const reserved = found(loose.filter((id) => byId.get(id)?.reserve).map((id) => person(id)));
  const free = found(loose.filter((id) => !byId.get(id)?.reserve).map((id) => person(id)));
  const blocks = active.map((party) => block(party)).filter(Boolean);
  const inactiveCount = resting.length + still.length;
  // Beside parties the few without one stand in rows
  const rows = shape === 'portrait' && active.length > 0 ? 'table' : view;

  return (
    <div className="space-y-10">
      {candidates.length === 0 && active.length === 0 && empty}
      {matches && blocks.length + travelling.length + free.length + reserved.length + still.length === 0 && <p className="text-fg-secondary">{noMatches}</p>}
      {blocks}
      {travelling.length > 0 && (
        <section aria-label={elsewhere}>
          <h2 className="realm-section-title">{elsewhere}</h2>
          <PersonTiles people={travelling} view={rows} shape={shape} columns={rows === view ? columns : undefined} />
        </section>
      )}
      {free.length > 0 && (
        <section aria-label={withoutParty}>
          {active.length + travelling.length > 0 && <h2 className="realm-section-title">{withoutParty}</h2>}
          <PersonTiles people={free} view={rows} shape={shape} columns={rows === view ? columns : undefined} />
        </section>
      )}
      {reserved.length > 0 && (
        <section aria-labelledby="players-reserve">
          <h2 id="players-reserve" className="realm-section-title">
            {dictionary.characters.handover.reserveGroup}
          </h2>
          <p className="mb-3 text-xs text-fg-secondary">{dictionary.characters.handover.reserveGroupHint}</p>
          <PersonTiles people={reserved} view="table" shape={shape} />
        </section>
      )}
      {inactiveCount > 0 && (
        <section>
          <Button variant="ghost" size="sm" icon={showsInactive ? 'chevron-up' : 'chevron-down'} aria-expanded={showsInactive} onClick={() => setShowsInactive(!showsInactive)}>
            {inactiveText(resting.length, still.length, dictionary, props.lang)}
          </Button>
          {(showsInactive || matches) && (
            <div className="mt-4 space-y-8">
              {resting.map((party) => block(party, true))}
              {still.length > 0 && <PersonTiles people={still} view="table" shape={shape} />}
            </div>
          )}
        </section>
      )}
      {creating && (
        <Dialog open title={p.create} onClose={onCreated} closeLabel={t.close}>
          <PartyForm campaignId={campaignId} identity={identity} locale={props.lang} party={null} cast={cast} data={parties} dictionary={dictionary} onDone={onCreated} />
        </Dialog>
      )}
      {menu.dialogs}
    </div>
  );
}

/** "Inactive: 1 party, 2 characters" */
function inactiveText(parties: number, characters: number, dictionary: TranslationDictionary, lang: string): string {
  const c = dictionary.players.counts;
  return formatMessage(dictionary.roster.inactiveCount, { list: new Intl.ListFormat(lang, { type: 'unit' }).format([...(parties > 0 ? [counted(parties, c.parties)] : []), ...(characters > 0 ? [counted(characters, c.characters)] : [])]) });
}

export const counted = (count: number, words: { one: string; other: string }): string => (count === 1 ? words.one : formatMessage(words.other, { count }));
