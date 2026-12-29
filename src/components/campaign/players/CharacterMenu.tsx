/**
 * The short three-dot menu of a character or NPC in the rosters (players
 * page and dashboard; plan 20261221_plan_next_stage/04, FB-18): role in the
 * party, parties, inactive, pass on or convert. The entries with more than
 * one answer open a panel under the row; opening the sheet is a click on the
 * row itself.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { later } from '../../base/Later';
import Button from '../../base/Button';
import OptionCard from '../../base/OptionCard';
import type { ActionMenuItem } from '../../base/ActionMenu';
import type { IconName } from '../../base/Icon';
import { changeReserve } from '../../character/changeReserve';
import type { ConvertTarget } from '../../character/ConvertToNpcDialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/toNpc';
import '../../../i18n/parts/players';
import type { Identity } from '../../../lib/crypto/identity';
import { partiesOf } from '../../../lib/campaign/parties';
import { changeRoster, isCharacterInactive, type Roster } from '../../../lib/campaign/roster';
import { changePartyRole, partyRoles, type PartyRole, type PartyRoleChoice } from '../../../lib/campaign/partyRoles';
import { characterReviewPath } from '../../../lib/campaign/paths';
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

type PanelKind = 'role' | 'parties' | 'pass';

export interface CharacterMenu {
  /** `partyId`: the party whose row shows the menu; without one the role panel lists every party of the character */
  items: (rowKey: string, character: MenuCharacter, partyId?: string) => ActionMenuItem[];
  /** The open panel of the row, or null */
  panel: (rowKey: string, character: MenuCharacter, partyId?: string) => ReactNode;
  /** Key of the row whose panel is open */
  openRow: string | null;
  /** Render once */
  dialogs: ReactNode;
}

const ROLE_ICONS: Record<PartyRole, IconName> = { leader: 'flag', deputy: 'shield', none: 'user' };

export function useCharacterMenu(options: CharacterMenuOptions): CharacterMenu {
  const { campaignId, identity, isDm, parties, roster, npcIds, own, nameOf, onRosterChanged, onChanged, lang, dictionary } = options;
  const t = dictionary.roster;
  const h = dictionary.characters.handover;
  const n = dictionary.toNpc;
  const [open, setOpen] = useState<{ row: string; kind: PanelKind } | null>(null);
  const [handingOver, setHandingOver] = useState<string | null>(null);
  const [converting, setConverting] = useState<ConvertTarget | null>(null);
  /** The menu button behind the open panel; a dialog opened from the panel gives the focus back to it */
  const menuButton = useRef<HTMLElement | null>(null);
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

  const items: CharacterMenu['items'] = (row, character, partyId) => {
    const list: ActionMenuItem[] = [];
    const inactive = isCharacterInactive(roster, character.id);
    if (rolesOf(character, partyId).length > 0) list.push({ id: 'role', label: t.role, icon: 'flag', onSelect: () => setOpen({ row, kind: 'role' }) });
    if ((isDm || (character.mine && !character.npc)) && parties.ready) list.push({ id: 'parties', label: t.manageParties, icon: 'users', onSelect: () => setOpen({ row, kind: 'parties' }) });
    if (isDm && !character.npc && !character.mine) list.push({ id: 'propose', label: t.propose, icon: 'pencil', href: characterReviewPath(options.campaignPublicId, character.publicId) });
    if (isDm) list.push(inactive ? { id: 'active', label: t.setActive, icon: 'circle-play', onSelect: () => void setInactive(character, false) } : { id: 'inactive', label: t.setInactive, icon: 'circle-pause', onSelect: () => void setInactive(character, true) });
    const passOn = () => {
      menuButton.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen({ row, kind: 'pass' });
    };
    if (isDm && character.passable) list.push({ id: 'pass', label: t.passOn, icon: 'user-check', onSelect: passOn });
    return list;
  };

  const passPanel = (character: MenuCharacter) => {
    const action = (label: string, hint: string, icon: IconName, run: () => void) => (
      <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
        <p className="min-w-0 flex-1 basis-48 text-xs text-fg-secondary">{hint}</p>
        <Button
          variant="secondary"
          size="sm"
          icon={icon}
          onClick={() => {
            close();
            menuButton.current?.focus({ preventScroll: true });
            run();
          }}
        >
          {label}
        </Button>
      </li>
    );
    const partyNames = partiesOf(character.id, parties.memberships, true).flatMap((id) => {
      const party = parties.parties.find((entry) => entry.id === id);
      return party ? [parties.nameOf(party.name)] : [];
    });
    return (
      <ul className="divide-y divide-line-subtle">
        {action(h.menuHandOver, t.handOverHint, 'user-check', () => setHandingOver(character.id))}
        {action(character.reserve ? h.menuUnreserve : h.menuReserve, character.reserve ? t.unreserveHint : t.reserveHint, 'reserve', () => void changeReserve(character.id, campaignId, !character.reserve, h, onChanged))}
        {action(n.menu, n.menuHint, 'user', () => setConverting({ id: character.id, name: character.name, parties: partyNames }))}
      </ul>
    );
  };

  const panel: CharacterMenu['panel'] = (row, character, partyId) => {
    if (open?.row !== row) return null;
    if (open.kind === 'role') {
      const roles = rolesOf(character, partyId);
      if (roles.length === 0) return null;
      return (
        <PanelFrame title={t.role} close={t.close} onClose={close}>
          <div className="space-y-4">
            {roles.map((role) => (
              <RolePicker key={role.partyId} campaignId={campaignId} character={character} role={role} partyName={partyName(parties, role.partyId, dictionary)} onChanged={onRosterChanged} t={t} />
            ))}
          </div>
        </PanelFrame>
      );
    }
    if (open.kind === 'parties') {
      return (
        <PanelFrame title={t.manageParties} close={t.close} onClose={close}>
          <PartyAssign campaignId={campaignId} characterId={character.id} isDm={isDm} data={parties} labels={dictionary.parties} />
        </PanelFrame>
      );
    }
    return (
      <PanelFrame title={formatMessage(t.passOnOf, { character: character.name })} close={t.close} onClose={close}>
        {passPanel(character)}
      </PanelFrame>
    );
  };

  const dialogs = (
    <>
      {handingOver && <HandoverDialog characterId={handingOver} onClose={() => setHandingOver(null)} identity={identity} campaignId={campaignId} onDone={onChanged} dictionary={dictionary} />}
      {converting && <ConvertToNpcDialog target={converting} onClose={() => setConverting(null)} identity={identity} campaignId={campaignId} nameOf={nameOf} onDone={onChanged} lang={lang} dictionary={dictionary} />}
    </>
  );

  return { items, panel, openRow: open?.row ?? null, dialogs };
}

const partyName = (data: PartyData, partyId: string, dictionary: TranslationDictionary): string => {
  const party = data.parties.find((entry) => entry.id === partyId);
  return party ? data.nameOf(party.name) : dictionary.parties.unknownParty;
};

/** A panel under a row; takes the focus when it opens, since the menu that opened it is gone */
function PanelFrame({ title, close, onClose, children }: { title: string; close: string; onClose: () => void; children: ReactNode }) {
  const heading = useRef<HTMLParagraphElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <div className="w-full space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-3" role="group" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <p ref={heading} tabIndex={-1} className="min-w-0 text-xs font-semibold text-fg-secondary outline-none">
          {title}
        </p>
        <Button variant="ghost" size="sm" icon="close" onClick={onClose}>
          {close}
        </Button>
      </div>
      {children}
    </div>
  );
}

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
  const label = formatMessage(t.roleOf, { character: character.name, party });
  return (
    <div className="space-y-2">
      <p className="text-xs text-fg-muted">{label}</p>
      <div role="radiogroup" aria-label={label} className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
        {role.choices.map((choice) => (
          <OptionCard key={choice} title={texts[choice].title} description={texts[choice].hint} icon={ROLE_ICONS[choice]} checked={role.current === choice} disabled={busy} onSelect={() => void choose(choice)} />
        ))}
      </div>
    </div>
  );
}
