/**
 * The short three-dot menu of a character or NPC in the rosters (players
 * page and dashboard; plan 20261221_plan_next_stage/04, FB-18): role in the
 * party, parties, inactive, pass on or convert. The entries with more than
 * one answer open a window; opening the sheet is a click on the row itself.
 */
import { useState, type ReactNode } from 'react';
import { later } from '../../base/Later';
import ChoiceRows from '../../base/ChoiceRows';
import Dialog from '../../base/Dialog';
import type { ActionMenuItem } from '../../base/ActionMenu';
import type { ConvertTarget } from '../../character/ConvertToNpcDialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import type { Identity } from '../../../lib/crypto/identity';
import { partiesOf } from '../../../lib/campaign/parties';
import { changeRoster, isCharacterInactive, type Roster } from '../../../lib/campaign/roster';
import { changePartyRole, partyRoles, type PartyRole, type PartyRoleChoice } from '../../../lib/campaign/partyRoles';
import { campaignCharacterEditPath, characterEditPath } from '../../../lib/characters/paths';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { PartyAssign } from '../workspace/CampaignParties';
import type { PartyData } from '../workspace/usePartyData';

// Loaded when they are shown (fix plan S8)
const HandoverDialog = later(() => import('../../character/HandoverDialog'));
const ConvertToNpcDialog = later(() => import('../../character/ConvertToNpcDialog'));

export interface MenuCharacter {
  id: string;
  publicId: string;
  name: string;
  npc: boolean;
  /** The caller owns the player character or plays the NPC */
  mine: boolean;
  reserve: boolean;
  /** An own, complete player character whose keys are in order: may be passed on or converted */
  passable: boolean;
}

interface CharacterMenuOptions {
  campaignId: string;
  campaignPublicId: string;
  identity: Identity;
  isDm: boolean;
  parties: PartyData;
  roster: Roster;
  /** NPC ids: they never vote and are no deputies */
  npcIds: ReadonlySet<string>;
  /** Characters the caller acts for: the leader's player appoints the deputy */
  own: ReadonlySet<string>;
  /** Name of any character of the campaign, null when it can't be read */
  nameOf: (characterId: string) => string | null;
  /** After an inactive or role change */
  onRosterChanged: () => void;
  /** After a handover, a reserve change or a conversion */
  onChanged: () => void;
  lang: string;
  dictionary: TranslationDictionary;
}

type WindowKind = 'role' | 'parties' | 'pass';

export interface CharacterMenu {
  /** `partyId`: the party whose row shows the menu; without one the window of the role lists every party of the character */
  items: (character: MenuCharacter, partyId?: string) => ActionMenuItem[];
  /** The windows the entries open; render once */
  dialogs: ReactNode;
}

export function useCharacterMenu(options: CharacterMenuOptions): CharacterMenu {
  const { campaignId, campaignPublicId, identity, isDm, parties, roster, npcIds, own, nameOf, onRosterChanged, onChanged, lang, dictionary } = options;
  const t = dictionary.roster;
  const [open, setOpen] = useState<{ kind: WindowKind; character: MenuCharacter; partyId?: string } | null>(null);
  const [converting, setConverting] = useState<ConvertTarget | null>(null);
  const close = () => setOpen(null);

  const rolesOf = (character: MenuCharacter, partyId?: string): PartyRoleChoice[] =>
    (partyId ? [partyId] : partiesOf(character.id, parties.memberships, true)).flatMap((id) => partyRoles({ partyId: id, characterId: character.id, memberships: parties.memberships, roster, npcs: npcIds, isDm, own }) ?? []);

  const setInactive = async (character: MenuCharacter, inactive: boolean) => {
    try {
      await changeRoster(campaignId, { action: 'characterInactive', characterId: character.id, inactive });
      showToast(formatMessage(inactive ? t.characterDeactivated : t.characterActivated, { character: character.name }));
      onRosterChanged();
    } catch (err) {
      console.error('[roster] Changing the inactive state failed:', err);
      showToast(t.failed, 'danger');
    }
  };

  const items: CharacterMenu['items'] = (character, partyId) => {
    const list: ActionMenuItem[] = [];
    const inactive = isCharacterInactive(roster, character.id);
    if (isDm && !character.npc) list.push({ id: 'edit', label: t.editSheet, icon: 'pencil', href: character.mine ? characterEditPath(character.publicId) : campaignCharacterEditPath(campaignPublicId, character.publicId) });
    if (rolesOf(character, partyId).length > 0) list.push({ id: 'role', label: t.role, icon: 'flag', onSelect: () => setOpen({ kind: 'role', character, partyId }) });
    if ((isDm || (character.mine && !character.npc)) && parties.ready) list.push({ id: 'parties', label: t.manageParties, icon: 'users', onSelect: () => setOpen({ kind: 'parties', character }) });
    if (isDm) list.push(inactive ? { id: 'active', label: t.setActive, icon: 'circle-play', onSelect: () => void setInactive(character, false) } : { id: 'inactive', label: t.setInactive, icon: 'circle-pause', onSelect: () => void setInactive(character, true) });
    if (isDm && character.passable) list.push({ id: 'pass', label: t.passOn, icon: 'user-check', onSelect: () => setOpen({ kind: 'pass', character }) });
    return list;
  };

  const partyNames = (id: string) =>
    partiesOf(id, parties.memberships, true).flatMap((partyId) => {
      const party = parties.parties.find((entry) => entry.id === partyId);
      return party ? [parties.nameOf(party.name)] : [];
    });
  const roles = open?.kind === 'role' ? rolesOf(open.character, open.partyId) : [];

  const dialogs = (
    <>
      {open?.kind === 'role' && (
        <Dialog open size="sm" title={t.role} description={open.character.name} onClose={close} closeLabel={t.close}>
          <div className="space-y-5">
            {roles.map((role) => (
              <RolePicker key={role.partyId} campaignId={campaignId} character={open.character} role={role} partyName={partyName(parties, role.partyId, dictionary)} onChanged={onRosterChanged} t={t} />
            ))}
          </div>
        </Dialog>
      )}
      {open?.kind === 'parties' && (
        <Dialog open size="sm" title={t.manageParties} description={open.character.name} onClose={close} closeLabel={t.close}>
          <PartyAssign campaignId={campaignId} characterId={open.character.id} isDm={isDm} data={parties} dictionary={dictionary} />
        </Dialog>
      )}
      {open?.kind === 'pass' && (
        <HandoverDialog
          characterId={open.character.id}
          name={open.character.name}
          reserve={open.character.reserve}
          onClose={close}
          onConvert={() => {
            setConverting({ id: open.character.id, name: open.character.name, parties: partyNames(open.character.id) });
            close();
          }}
          identity={identity}
          campaignId={campaignId}
          campaignPublicId={campaignPublicId}
          onDone={onChanged}
          dictionary={dictionary}
        />
      )}
      {converting && <ConvertToNpcDialog target={converting} onClose={() => setConverting(null)} identity={identity} campaignId={campaignId} nameOf={nameOf} onDone={onChanged} lang={lang} dictionary={dictionary} />}
    </>
  );

  return { items, dialogs };
}

const partyName = (data: PartyData, partyId: string, dictionary: TranslationDictionary): string => {
  const party = data.parties.find((entry) => entry.id === partyId);
  return party ? data.nameOf(party.name) : dictionary.parties.unknownParty;
};

/** Leader, deputy or neither for one party; a choice is stored at once */
function RolePicker({ campaignId, character, role, partyName: party, onChanged, t }: { campaignId: string; character: MenuCharacter; role: PartyRoleChoice; partyName: string; onChanged: () => void; t: TranslationDictionary['roster'] }) {
  const [busy, setBusy] = useState(false);
  const texts: Record<PartyRole, { title: string; hint?: string; done: string }> = {
    leader: { title: t.roleLeader, hint: t.roleLeaderHint, done: formatMessage(t.appointed, { character: character.name }) },
    deputy: { title: t.roleDeputy, hint: t.roleDeputyHint, done: formatMessage(t.deputyAppointed, { character: character.name }) },
    none: { title: t.roleNone, done: role.current === 'leader' ? t.leaderRemoved : t.deputyRemoved },
  };
  const choose = async (next: PartyRole) => {
    if (busy || next === role.current) return;
    setBusy(true);
    try {
      await changePartyRole(campaignId, character.id, role, next);
      showToast(texts[next].done);
    } catch (err) {
      console.error('[roster] Changing a role failed:', err);
      showToast(t.failed, 'danger');
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  return (
    <ChoiceRows
      label={party}
      value={role.current}
      onChange={(next) => void choose(next)}
      options={role.choices.map((choice) => ({ value: choice, label: texts[choice].title, detail: texts[choice].hint, disabled: busy }))}
    />
  );
}
