/**
 * Player characters of a campaign as a table or as cards (player management,
 * tab "Player characters"). DM roles also see the approval state and the
 * open points of each sheet, can settle them and assign parties.
 */
import { Fragment, useState, type ReactNode } from 'react';
import UserAvatar from '../../base/UserAvatar';
import Icon from '../../base/Icon';
import Tag from '../../base/Tag';
import ActionMenu from '../../base/ActionMenu';
import { useCharacterMenu, type MenuCharacter } from './CharacterMenu';
import { useRoster } from './useRoster';
import type { Identity } from '../../../lib/crypto/identity';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import { formatMessage } from '../../../lib/ui/format';
import type { Problem } from '../../../lib/rules/srd521/problems';
import { isCharacterInactive } from '../../../lib/campaign/roster';
import { characterReviewPath } from '../../../lib/campaign/paths';
import { campaignCharacterPath } from '../../../lib/characters/paths';
import { PartyLine } from '../workspace/CampaignParties';
import type { usePartyData } from '../workspace/usePartyData';
import ViewToggle, { useOverviewView } from './ViewToggle';
import PortraitImage from '../../character/PortraitImage';
import type { PortraitRef } from '../../../lib/rules/srd521/parse';
import '../../../styles/play.css';
import '../../../styles/campaign.css';

export type ApprovalStatus = 'draft' | 'pending' | 'changed' | 'approved';

/** What the check of a sheet found, with the words for it */
export interface SheetPoints {
  list: Problem[];
  messages: string[];
  /** Points a DM role allows as they stand; they are not in the list */
  allowed: number;
  /** What is allowed could not be loaded */
  unknown: boolean;
}

export interface OverviewCharacter {
  id: string;
  publicId: string;
  name: string | null;
  classLabel: string | null;
  level: number | null;
  ownerId: string;
  ownerName: string;
  portrait: PortraitRef | null;
  art?: string;
  /** Parked in reserve by its owner (a DM role) for a later player */
  reserve?: true;
  /** Complete and not waiting for re-encryption: its owner may hand it over or park it */
  handOverable?: true;
  /** DM roles only */
  status?: ApprovalStatus;
  /** DM roles only; null when the sheet can't be opened */
  problems?: SheetPoints | null;
}

interface Props {
  characters: OverviewCharacter[];
  /** Members without a character in this campaign */
  without: { id: string; name: string; avatarUrl: string | null }[];
  /** Opens the member in the members tab (role change) */
  onManageMember?: (id: string) => void;
  isDm: boolean;
  campaignId: string;
  campaignPublicId: string;
  parties: ReturnType<typeof usePartyData>;
  /** Characters with an advancement waiting */
  advancing: ReadonlySet<string>;
  /** Parties of player characters, shown above the characters in no party */
  partySection?: ReactNode;
  /** "New character" link; null when the member can't bring one (guests) */
  newCharacterHref: string | null;
  userId: string;
  identity: Identity;
  /** Name of any character or NPC of the campaign, null when it can't be read */
  nameOfAny: (characterId: string) => string | null;
  lang: string;
  /** Reloads the list after a handover, a reserve change or a conversion */
  onChanged: () => void;
  dictionary: TranslationDictionary;
}

/** "Advancement" next to a name: a level up or an entry waits */
export function AdvancementMarker({ label }: { label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-2xs font-semibold text-gold">
      <Icon name="level-up" />
      {label}
    </span>
  );
}

export default function CharacterOverview({ characters: all, without, onManageMember, isDm, campaignId, campaignPublicId, parties, advancing, partySection, newCharacterHref, userId, identity, nameOfAny, lang, onChanged, dictionary }: Props) {
  // With a party section the list below it holds the characters in no party
  const inParty = new Set(parties.memberships.map((membership) => membership.characterId));
  const unparted = partySection ? all.filter((character) => !inParty.has(character.id)) : all;
  // Characters in reserve form their own group below
  const characters = unparted.filter((character) => !character.reserve);
  const reserved = unparted.filter((character) => character.reserve);
  const h = dictionary.characters.handover;
  const t = dictionary.players;
  const [view, setView] = useOverviewView('realm.players.characters.view');
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (id: string) => setOpen(open === id ? null : id);

  const nameOf = (character: OverviewCharacter) => character.name ?? dictionary.characters.card.unnamed;
  const classLevel = (character: OverviewCharacter) =>
    [character.classLabel, character.level ? formatMessage(dictionary.characters.card.level, { level: character.level }) : null].filter(Boolean).join(' · ');

  const { roster, reload } = useRoster(campaignId);
  const known = new Set(all.map((character) => character.id));
  const menu = useCharacterMenu({
    campaignId,
    campaignPublicId,
    identity,
    isDm,
    parties,
    roster,
    npcIds: new Set(parties.memberships.map((row) => row.characterId).filter((id) => !known.has(id))),
    own: new Set(all.filter((character) => character.ownerId === userId).map((character) => character.id)),
    nameOf: nameOfAny,
    onRosterChanged: reload,
    onChanged,
    lang,
    dictionary,
  });
  const target = (character: OverviewCharacter): MenuCharacter => ({
    id: character.id,
    publicId: character.publicId,
    name: nameOf(character),
    npc: false,
    mine: character.ownerId === userId,
    reserve: character.reserve === true,
    passable: character.ownerId === userId && character.handOverable === true,
  });
  const actionMenu = (character: OverviewCharacter) => <ActionMenu label={formatMessage(dictionary.roster.characterActions, { character: nameOf(character) })} items={menu.items(character.id, target(character))} />;
  const openLink = (character: OverviewCharacter, className: string) => (
    <a href={campaignCharacterPath(campaignPublicId, character.publicId)} className={className} title={formatMessage(dictionary.characters.card.openNamed, { name: nameOf(character) })}>
      {nameOf(character)}
    </a>
  );
  const inactiveTag = (character: OverviewCharacter) => isCharacterInactive(roster, character.id) && <Tag variant="neutral">{dictionary.roster.inactive}</Tag>;

  /** DM roles: the open points of a sheet and the way to settle them, or to what is allowed on it */
  const openPoints = (character: OverviewCharacter) => {
    const count = character.problems?.list.length ?? 0;
    if (!isDm) return null;
    if (count === 0) {
      return character.problems?.allowed ? (
        <a className="realm-details-link relative z-10" href={characterReviewPath(campaignPublicId, character.publicId)}>
          {t.allowedPoints}
        </a>
      ) : null;
    }
    return (
      <div className="relative z-10 flex flex-wrap items-center gap-2">
        <button type="button" className="realm-details-link" aria-expanded={open === character.id} onClick={() => toggle(character.id)}>
          {formatMessage(t.problemCount, { count })}
        </button>
        <a className="realm-btn realm-btn--primary realm-btn--sm" href={characterReviewPath(campaignPublicId, character.publicId)}>
          <Icon name="list-checks" />
          {t.settle}
        </a>
      </div>
    );
  };

  const owner = (character: OverviewCharacter) =>
    character.reserve ? (
      <span className="inline-flex items-center gap-1.5 text-gold">
        <Icon name="reserve" />
        {h.reserveTag}
      </span>
    ) : (
      character.ownerName || t.unnamedMember
    );

  const status = (character: OverviewCharacter) => {
    if (!isDm) return null;
    if (character.problems === null) return <span className="text-xs text-fg-muted">{t.sheetLocked}</span>;
    // Tags only for states that need action
    if (character.status === 'pending' || character.status === 'changed') return <Tag variant="warning">{dictionary.characters.review.status[character.status]}</Tag>;
    // The normal case ("Approved") needs no marker
    return character.status && character.status !== 'approved' ? <span className="text-xs text-fg-muted">{dictionary.characters.review.status[character.status]}</span> : null;
  };

  const details = (character: OverviewCharacter) => {
    const problems = character.problems;
    if (!problems || problems.list.length === 0) return null;
    return (
      <ol className="space-y-1.5 rounded-lg border border-line-subtle bg-surface-sunken p-3">
        {problems.unknown && <li className="text-sm text-warning">{t.allowedUnknown}</li>}
        {problems.list.map((problem, index) => (
          <li key={`${problem.issue.code}|${problem.issue.path ?? ''}|${index}`} className="flex flex-wrap items-baseline gap-2 text-sm">
            <span className="text-2xs font-semibold uppercase tracking-wider text-fg-faint">{t.stages[problem.stage]}</span>
            <span className="text-fg">{problems.messages[index]}</span>
          </li>
        ))}
      </ol>
    );
  };

  const listOf = (characters: OverviewCharacter[]) =>
    view === 'table' ? (
        <div className="overflow-x-auto rounded-xl border border-line realm-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-fg-muted whitespace-nowrap">
                <th className="px-4 py-2 font-medium">{t.columns.name}</th>
                <th className="px-4 py-2 font-medium">{t.columns.player}</th>
                <th className="px-4 py-2 font-medium">{t.columns.classLevel}</th>
                <th className="px-4 py-2 font-medium">{t.columns.parties}</th>
                {isDm && <th className="px-4 py-2 font-medium">{t.columns.status}</th>}
                <th className="px-4 py-2 font-medium">
                  <span className="sr-only">{t.columns.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {characters.map((character) => (
                <Fragment key={character.id}>
                  <tr className="realm-row-hover border-t border-line-subtle align-top">
                    <td className="px-4 py-3 font-semibold text-fg whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        {openLink(character, 'realm-sheet-link')}
                        {inactiveTag(character)}
                        {advancing.has(character.id) && <AdvancementMarker label={t.advancement} />}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-fg-secondary">{owner(character)}</td>
                    <td className="px-4 py-3 text-fg-secondary whitespace-nowrap">{classLevel(character)}</td>
                    <td className="px-4 py-3">
                      <PartyLine characterId={character.id} data={parties} labels={dictionary.parties} />
                    </td>
                    {isDm && <td className="px-4 py-3">{status(character)}</td>}
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        {openPoints(character)}
                        <div className="realm-row-link__menu">{actionMenu(character)}</div>
                      </div>
                    </td>
                  </tr>
                  {(open === character.id || menu.openRow === character.id) && (
                    <tr>
                      <td colSpan={6} className="space-y-3 px-4 pb-3">
                        {open === character.id && details(character)}
                        {menu.panel(character.id, target(character))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {characters.map((character) => (
            <li key={character.id} className="rounded-xl border border-line realm-surface p-4 space-y-3">
              <div className="realm-row-link" data-card>
                <PortraitImage portrait={character.portrait} art={character.art} alt="" className="w-14 h-14 shrink-0 self-start" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="flex min-w-0 flex-wrap items-center gap-x-2 font-semibold text-fg">
                    {openLink(character, 'realm-row-link__open truncate')}
                    {inactiveTag(character)}
                    {advancing.has(character.id) && <AdvancementMarker label={t.advancement} />}
                  </p>
                  <p className="truncate text-xs text-fg-muted">{classLevel(character)}</p>
                  <p className="flex items-center gap-1.5 text-xs text-fg-secondary">
                    {!character.reserve && <Icon name="user" className="text-fg-faint" />}
                    <span className="truncate">{owner(character)}</span>
                  </p>
                  <PartyLine characterId={character.id} data={parties} labels={dictionary.parties} />
                  {status(character) && <div className="pt-1">{status(character)}</div>}
                </div>
                <div className="realm-row-link__menu shrink-0 self-start">{actionMenu(character)}</div>
              </div>
              {openPoints(character)}
              {open === character.id && details(character)}
              {menu.panel(character.id, target(character))}
            </li>
          ))}
        </ul>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">{t.charactersIntro}</p>
        <div className="flex flex-wrap items-center gap-3">
          <ViewToggle value={view} onChange={setView} labels={t.view} />
          {newCharacterHref && (
            <a className="realm-btn realm-btn--primary realm-btn--md" href={newCharacterHref}>
              <Icon name="plus" />
              {dictionary.characters.review.create}
            </a>
          )}
        </div>
      </div>

      {partySection}

      {partySection && characters.length > 0 && <h2 className="font-serif text-lg font-bold text-heading">{dictionary.roster.withoutParty}</h2>}

      {all.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.noCharacters}</p>
      ) : characters.length === 0 ? null : (
        listOf(characters)
      )}

      {reserved.length > 0 && (
        <section className="space-y-3" aria-labelledby="players-reserve">
          <h2 id="players-reserve" className="flex items-center gap-2 font-serif text-lg font-bold text-heading">
            <Icon name="reserve" className="text-gold" />
            {h.reserveGroup}
          </h2>
          <p className="text-xs text-fg-muted">{h.reserveGroupHint}</p>
          {listOf(reserved)}
        </section>
      )}

      {isDm && without.length > 0 && (
        <section className="space-y-2" aria-labelledby="players-without">
          <h3 id="players-without" className="text-xs font-semibold uppercase tracking-wider text-fg-faint">
            {t.membersWithout}
          </h3>
          {/* Cards, not chips (plan 20261219_plan_ui_feedback_round.md, 1.4): a player without a character is something to act on */}
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {without.map((member) => (
              <li key={member.id} className="flex items-center gap-3 rounded-xl border border-dashed border-line realm-surface p-3">
                <UserAvatar src={member.avatarUrl} name={member.name || t.unnamedMember} size="md" ring="warning" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-fg">{member.name || t.unnamedMember}</p>
                  <p className="text-xs text-fg-muted">{t.members.noCharacter}</p>
                </div>
                {onManageMember && (
                  <button type="button" className="realm-details-link shrink-0" onClick={() => onManageMember(member.id)}>
                    {t.members.showMembers}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {menu.dialogs}
    </div>
  );
}
