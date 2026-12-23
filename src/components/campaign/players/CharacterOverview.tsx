/**
 * Player characters of a campaign as a table or as cards (player management,
 * tab "Player characters"). DM roles also see the approval state and the
 * open points of each sheet, can take a sheet over and assign parties.
 */
import { Fragment, useState, type ReactNode } from 'react';
import UserAvatar from '../../base/UserAvatar';
import Icon from '../../base/Icon';
import Tag from '../../base/Tag';
import ActionMenu from '../../base/ActionMenu';
import HandoverDialog, { changeReserve } from '../../character/HandoverDialog';
import type { Identity } from '../../../lib/crypto/identity';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import type { Problem } from '../../../lib/rules/srd521/problems';
import { campaignCharacterPath } from '../../../lib/characters/paths';
import { PartyAssign, PartyLine, type usePartyData } from '../workspace/CampaignParties';
import ViewToggle, { useOverviewView } from './ViewToggle';
import { PortraitImage } from '../../character/wizard/StepDetails';
import type { PortraitRef } from '../../../lib/rules/srd521/parse';

export type ApprovalStatus = 'draft' | 'pending' | 'changed' | 'approved';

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
  problems?: { list: Problem[]; messages: string[] } | null;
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
  /** Reloads the list after a handover or a reserve change */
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

export default function CharacterOverview({ characters: all, without, onManageMember, isDm, campaignId, campaignPublicId, parties, advancing, partySection, newCharacterHref, userId, identity, onChanged, dictionary }: Props) {
  // With a party section the list below it holds the characters in no party
  const inParty = new Set(parties.memberships.map((membership) => membership.characterId));
  const unparted = partySection ? all.filter((character) => !inParty.has(character.id)) : all;
  // Characters in reserve form their own group below
  const characters = unparted.filter((character) => !character.reserve);
  const reserved = unparted.filter((character) => character.reserve);
  const [handingOver, setHandingOver] = useState<string | null>(null);
  const h = dictionary.characters.handover;
  const t = dictionary.players;
  const [view, setView] = useOverviewView('realm.players.characters.view');
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (id: string) => setOpen(open === id ? null : id);

  const nameOf = (character: OverviewCharacter) => character.name ?? dictionary.characters.card.unnamed;
  const classLevel = (character: OverviewCharacter) =>
    [character.classLabel, character.level ? formatMessage(dictionary.characters.card.level, { level: character.level }) : null].filter(Boolean).join(' · ');

  const actions = (character: OverviewCharacter) => {
    const count = character.problems?.list.length ?? 0;
    return (
      <div className="flex flex-wrap items-center gap-2">
        {isDm && (
          <button type="button" className="realm-details-link" aria-expanded={open === character.id} onClick={() => toggle(character.id)}>
            {count > 0 ? formatMessage(t.problemCount, { count }) : t.more}
          </button>
        )}
        {isDm && count > 0 && (
          <a className="realm-btn realm-btn--primary realm-btn--sm" href={`/campaigns/${campaignPublicId}/players/${character.publicId}/review`}>
            <Icon name="list-checks" />
            {t.takeOver}
          </a>
        )}
        <a className="realm-btn realm-btn--secondary realm-btn--sm" href={campaignCharacterPath(campaignPublicId, character.publicId)}>
          <Icon name="eye" />
          {isDm ? t.review : dictionary.characters.card.open}
        </a>
        {isDm && character.ownerId === userId && character.handOverable && (
          <ActionMenu
            label={formatMessage(dictionary.roster.characterActions, { character: nameOf(character) })}
            items={[
              { id: 'handover', label: h.menuHandOver, icon: 'user-check', onSelect: () => setHandingOver(character.id) },
              {
                id: 'reserve',
                label: character.reserve ? h.menuUnreserve : h.menuReserve,
                icon: 'reserve',
                onSelect: () => void changeReserve(character.id, campaignId, !character.reserve, h, onChanged),
              },
            ]}
          />
        )}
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
    const count = problems?.list.length ?? 0;
    return (
      <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3 space-y-3">
        {problems && count > 0 && (
          <ol className="space-y-1.5">
            {problems.list.map((problem, index) => (
              <li key={`${problem.issue.code}|${problem.issue.path ?? ''}|${index}`} className="flex flex-wrap items-baseline gap-2 text-sm">
                <span className="text-2xs font-semibold uppercase tracking-wider text-fg-faint">{t.stages[problem.stage]}</span>
                <span className="text-fg">{problems.messages[index]}</span>
              </li>
            ))}
          </ol>
        )}
        {problems && count === 0 && <p className="text-xs text-fg-muted">{t.noProblems}</p>}
        <div>
          <p className="text-xs font-semibold text-fg-secondary mb-2">{dictionary.parties.assign}</p>
          <PartyAssign campaignId={campaignId} characterId={character.id} isDm data={parties} labels={dictionary.parties} />
        </div>
      </div>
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
                  <tr className="border-t border-line-subtle align-top">
                    <td className="px-4 py-3 font-semibold text-fg whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        {nameOf(character)}
                        {advancing.has(character.id) && <AdvancementMarker label={t.advancement} />}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-fg-secondary">{owner(character)}</td>
                    <td className="px-4 py-3 text-fg-secondary whitespace-nowrap">{classLevel(character)}</td>
                    <td className="px-4 py-3">
                      <PartyLine characterId={character.id} data={parties} labels={dictionary.parties} />
                    </td>
                    {isDm && <td className="px-4 py-3">{status(character)}</td>}
                    <td className="px-4 py-3">{actions(character)}</td>
                  </tr>
                  {isDm && open === character.id && (
                    <tr>
                      <td colSpan={6} className="px-4 pb-3">
                        {details(character)}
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
              <div className="flex items-start gap-3">
                <a href={campaignCharacterPath(campaignPublicId, character.publicId)} className="realm-sheet-link shrink-0" data-picture title={formatMessage(dictionary.characters.card.openNamed, { name: nameOf(character) })} aria-label={formatMessage(dictionary.characters.card.openNamed, { name: nameOf(character) })}>
                  <PortraitImage portrait={character.portrait} art={character.art} alt="" className="w-14 h-14" />
                </a>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="flex min-w-0 flex-wrap items-center gap-x-2 font-semibold text-fg">
                    <span className="truncate">{nameOf(character)}</span>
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
              </div>
              {actions(character)}
              {isDm && open === character.id && details(character)}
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
      <HandoverDialog characterId={handingOver} onClose={() => setHandingOver(null)} identity={identity} campaignId={campaignId} onDone={onChanged} dictionary={dictionary} />
    </div>
  );
}
