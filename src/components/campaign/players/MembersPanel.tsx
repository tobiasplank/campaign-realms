/**
 * Members of the campaign (plan
 * documentation/20261221_plan_next_stage/03_roles.md, section 3; redesign,
 * stage 9): a list per role with picture, crown, characters and led parties,
 * and beside them the fingerprints of their keys. Whoever may change a member
 * does it from the row's menu, in a window that says first what it means; the
 * database does the rest (see lib/campaign/memberRoles.ts). While only one
 * member holds a key, it says that before they go, and they can't go by
 * themselves. Above the lists DMs read when the owner is away, below them
 * everyone can leave.
 */
import { useCallback, useEffect, useState } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Button from '../../base/Button';
import ChoiceRows from '../../base/ChoiceRows';
import ConfirmDialog from '../../base/ConfirmDialog';
import Dialog from '../../base/Dialog';
import PictureRow from '../../base/PictureRow';
import UserAvatar from '../../base/UserAvatar';
import HeaderPart from '../../presentation/HeaderPart';
import { PassCrownDialog, SilverCrownDialog } from '../crowns/CrownDialogs';
import CrownNotice from '../crowns/CrownNotice';
import { CROWN_CLASS, CrownMark } from '../crowns/CrownTag';
import KeyFingerprints from '../workspace/KeyFingerprints';
import type { PartyData } from '../workspace/usePartyData';
import type { Locale } from '../../../i18n';
import '../../../i18n/parts/crowns';
import '../../../i18n/parts/onlyKey';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import { changeMemberRole, fetchCrowns, leaveCampaign, removeMember, setDeputy, type Crowns } from '../../../lib/campaign/crowns';
import { fetchOnlyKeys } from '../../../lib/campaign/onlyKeys';
import { shownRole } from '../../../lib/campaign/roles';
import { ASSIGNABLE_ROLES, assignableRoles, mayLeaveCampaign, mayRemoveMember, roleChangeEffect, type AssignableRole } from '../../../lib/campaign/memberRoles';
import { fetchRoster, EMPTY_ROSTER, type Roster } from '../../../lib/campaign/roster';
import { hasCampaignRight, isCampaignDm, ROLE_HIERARCHY } from '../../../lib/rbac';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { CampaignKeyKind } from '../../../types/database.types';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { scrollBehavior } from '../../../lib/ui/motion';
import { OPEN_INVITES_EVENT } from '../../../lib/ui/campaignEvents';
import { queueToast, showFailure, showToast } from '../../../lib/ui/toast';
import { counted } from './Roster';
import '../../../styles/campaign.css';
import '../../../styles/party.css';

interface Props {
  campaignId: string;
  campaignTitle: string;
  userId: string;
  members: CampaignPlayer[];
  records: CampaignCharacterRecord[];
  parties: PartyData;
  /** Character names from the opened cards */
  characterName: (id: string) => string | null;
  onChanged: () => void;
  lang: Locale;
  dictionary: TranslationDictionary;
}

/** What a window asks about a member; `role` is the one chosen so far */
type Pending = { userId: string } & ({ kind: 'role'; role: AssignableRole } | { kind: 'remove' });

const CROWN_TABLES = ['campaign_crown_requests', 'campaigns', 'campaign_members'] as const;
const ROSTER_TABLES = ['campaign_party_settings', 'campaign_party_members'] as const;

/** Crowns, running request and absence; null until loaded */
function useCrowns(campaignId: string): [Crowns | null, () => void] {
  const [crowns, setCrowns] = useState<Crowns | null>(null);
  const reload = useCallback(() => {
    fetchCrowns(campaignId)
      .then(setCrowns)
      .catch((err) => console.error('[crowns] Loading the crowns failed:', err));
  }, [campaignId]);
  useEffect(reload, [reload]);
  useRealtime(campaignId, CROWN_TABLES, reload, { throttleMs: 1500 });
  return [crowns, reload];
}

/** The keys only `memberId` holds; null while that is being asked. When asking fails, the change goes on without the warning. */
function useOnlyKeys(campaignId: string, memberId: string | null): CampaignKeyKind[] | null {
  const [known, setKnown] = useState<{ memberId: string; kinds: CampaignKeyKind[] } | null>(null);
  useEffect(() => {
    if (!memberId) return;
    let active = true;
    setKnown(null);
    fetchOnlyKeys(campaignId, memberId)
      .catch((err: unknown) => {
        console.error('[players] Asking for the only holder of a key failed:', err);
        return [];
      })
      .then((kinds) => active && setKnown({ memberId, kinds }));
    return () => {
      active = false;
    };
  }, [campaignId, memberId]);
  return memberId === null ? [] : known?.memberId === memberId ? known.kinds : null;
}

/** Names of the parties each character leads */
function useLedParties(campaignId: string, parties: PartyData): (characterId: string) => string[] {
  const [roster, setRoster] = useState<Roster>(EMPTY_ROSTER);
  const reload = useCallback(() => {
    fetchRoster(campaignId)
      .then(setRoster)
      .catch((err) => console.error('[players] Loading the party leaders failed:', err));
  }, [campaignId]);
  useEffect(reload, [reload]);
  useRealtime(campaignId, ROSTER_TABLES, reload, { throttleMs: 1500 });
  return (characterId) =>
    parties.parties
      .filter((party) => roster.settings.some((row) => row.partyId === party.id && row.leaderCharacterId === characterId && !row.inactiveSince))
      .map((party) => parties.nameOf(party.name));
}

/** Links from elsewhere point at a member with #member-<id>; the rows stand after the browser looked for it */
let scrolledToLinked = false;
const scrollToLinked = (element: HTMLElement | null) => {
  const row = element && !scrolledToLinked && window.location.hash.startsWith('#member-') ? document.getElementById(window.location.hash.slice(1)) : null;
  if (!row) return;
  scrolledToLinked = true;
  requestAnimationFrame(() => row.scrollIntoView({ behavior: scrollBehavior(), block: 'center' }));
};

export default function MembersPanel({ campaignId, campaignTitle, userId, members, records, parties, characterName, onChanged, lang, dictionary }: Props) {
  const t = dictionary.players.members;
  const only = dictionary.onlyKey;
  const actor = members.find((member) => member.id === userId);
  const isDm = isCampaignDm(actor?.role);
  const givesCrowns = hasCampaignRight(actor?.role, 'assign_deputy');
  const [crowns, reloadCrowns] = useCrowns(campaignId);
  const leads = useLedParties(campaignId, parties);
  const [pending, setPending] = useState<Pending | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [crown, setCrown] = useState<{ kind: 'gold' | 'silver'; member: CampaignPlayer } | null>(null);
  const [busy, setBusy] = useState(false);

  const target = members.find((member) => member.id === pending?.userId);
  const asksKeys = isDm && target && (pending?.kind === 'remove' || (isCampaignDm(target.role) && pending?.kind === 'role' && !isCampaignDm(pending.role)));
  const onlyTheirs = useOnlyKeys(campaignId, asksKeys ? target.id : null);
  const onlyMine = useOnlyKeys(campaignId, leaving && isDm ? userId : null);

  const nameOf = (member: CampaignPlayer | undefined) => member?.name || dictionary.players.unnamedMember;
  const memberName = (id: string) => nameOf(members.find((member) => member.id === id));
  const deputy = members.find((member) => member.deputy);
  const close = () => setPending(null);

  const refresh = () => {
    onChanged();
    reloadCrowns();
  };
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      showToast(done);
      close();
      refresh();
    } catch (err) {
      showFailure(err, t.errors.failed);
    } finally {
      setBusy(false);
    }
  };
  const leave = async () => {
    setBusy(true);
    try {
      await leaveCampaign(campaignId, userId);
      queueToast(t.left);
      window.location.assign('/dashboard');
    } catch (err) {
      showFailure(err, t.errors.failed);
      setBusy(false);
    }
  };

  const menuOf = (member: CampaignPlayer): ActionMenuItem[] => {
    if (!actor) return [];
    const items: ActionMenuItem[] = [];
    if (assignableRoles(actor, member).length > 0) items.push({ id: 'role', label: t.changeRole, icon: 'user-check', onSelect: () => setPending({ userId: member.id, kind: 'role', role: shownRole(member.role) }) });
    if (givesCrowns && member.role === 'dm') {
      items.push(
        { id: 'owner', label: t.makeOwner, icon: 'crown', iconClassName: CROWN_CLASS.gold, onSelect: () => setCrown({ kind: 'gold', member }) },
        member.deputy
          ? { id: 'no-deputy', label: t.takeDeputy, icon: 'crown', iconClassName: CROWN_CLASS.silver, onSelect: () => void run(() => setDeputy(campaignId, null), dictionary.crowns.silver.takenBack) }
          : { id: 'deputy', label: t.makeDeputy, icon: 'crown', iconClassName: CROWN_CLASS.silver, onSelect: () => setCrown({ kind: 'silver', member }) },
      );
    }
    if (mayRemoveMember(actor, member)) items.push({ id: 'remove', label: t.remove, icon: 'user-minus', tone: 'danger', separated: true, onSelect: () => setPending({ userId: member.id, kind: 'remove' }) });
    return items;
  };

  const row = (member: CampaignPlayer) => {
    const own = records.filter((record) => record.owner.id === member.id && !record.reserve);
    const names = own.map((record) => characterName(record.id)).filter((value): value is string => Boolean(value));
    const plays = own.length === 0 ? null : names.length > 0 ? names.join(', ') : own.length === 1 ? t.oneCharacter : formatMessage(t.characters, { count: own.length });
    const crownWord = member.role === 'owner' ? dictionary.crowns.owner : member.deputy ? dictionary.crowns.deputy : null;
    // Who has neither a crown nor a character says why the line would be empty; the reader reads "You"
    const nothing = member.role === 'guest' ? t.watches : isCampaignDm(member.role) ? (member.id === userId ? null : dictionary.roles.dm) : t.noCharacter;
    const detail = [member.id === userId ? t.you : null, crownWord, plays ?? (crownWord ? null : nothing), ...own.flatMap((record) => leads(record.id)).map((party) => formatMessage(t.leads, { party }))].filter(Boolean);
    const items = menuOf(member);
    return (
      <PictureRow
        key={member.id}
        picture={<UserAvatar src={member.avatarUrl} name={nameOf(member)} size="md" className="realm-member__picture" />}
        name={
          <span id={`member-${member.id}`} className="scroll-mt-40">
            {nameOf(member)}
            {crownWord && <CrownMark kind={member.role === 'owner' ? 'gold' : 'silver'} className="ml-1.5 inline-block text-lg" />}
          </span>
        }
        detail={detail.join(', ')}
        end={items.length > 0 && <ActionMenu label={formatMessage(t.roleLabel, { name: nameOf(member) })} items={items} disabled={busy} />}
      />
    );
  };

  const sorted = [...members].sort((a, b) => ROLE_HIERARCHY[a.role] - ROLE_HIERARCHY[b.role] || Number(b.deputy) - Number(a.deputy) || compareLabels(nameOf(a), nameOf(b), lang));
  const canLeave = actor ? mayLeaveCampaign(actor.role, deputy !== undefined) : false;
  const blocked = Boolean(onlyMine?.length);
  const invite = (className: string) =>
    hasCampaignRight(actor?.role, 'manage_members') && (
      <div className={className}>
        <Button variant="primary" className="max-lg:w-full" aria-haspopup="dialog" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_INVITES_EVENT))}>
          {t.invite}
        </Button>
      </div>
    );

  // What a change of the target means, with the keys that would be lost
  const name = nameOf(target);
  const nextRole = pending?.kind === 'role' ? pending.role : null;
  const changes = target !== undefined && nextRole !== null && nextRole !== shownRole(target.role);
  const taken = pending ? (onlyTheirs ?? []).filter((kind) => !nextRole || kind === 'dm') : [];
  const warning = taken.length > 0 ? formatMessage(only[taken.includes('campaign') ? 'campaign' : 'dm'], { name }) : null;
  const options = actor && target ? assignableRoles(actor, target) : [];

  return (
    <div className="space-y-6">
      <HeaderPart place="line">{counted(members.length, dictionary.players.counts.people)}</HeaderPart>
      <div className="realm-module-top max-lg:hidden">{invite('')}</div>
      {crowns && isDm && <CrownNotice campaignId={campaignId} campaignTitle={campaignTitle} userId={userId} crowns={crowns} nameOf={memberName} lang={lang} dictionary={dictionary} onChanged={refresh} />}
      <div className="realm-members" ref={scrollToLinked}>
        {ASSIGNABLE_ROLES.map((role) => {
          const group = sorted.filter((member) => shownRole(member.role) === role);
          if (group.length === 0) return null;
          return (
            <section key={role} aria-labelledby={`members-${role}`} data-role={role}>
              <h2 id={`members-${role}`} className="realm-section-title">
                {t.groups[role]}
              </h2>
              <ul className="realm-surface realm-list-rule realm-picture-rows">{group.map(row)}</ul>
            </section>
          );
        })}
        <KeyFingerprints lang={lang} userId={userId} campaignId={campaignId} />
        {actor && (
          <div className="realm-members__leave">
            <Button variant="danger" size="sm" className="max-md:w-full" disabled={!canLeave || busy} aria-haspopup="dialog" onClick={() => setLeaving(true)}>
              {t.leave}
            </Button>
            {!canLeave && <p className="text-xs text-fg-secondary">{t.leaveBlocked}</p>}
          </div>
        )}
      </div>
      {invite('realm-module-new lg:hidden')}

      {target && nextRole && (
        <Dialog open size="sm" title={formatMessage(t.roleOf, { name })} description={formatMessage(t.roleNow, { role: dictionary.roles[shownRole(target.role)] })} onClose={close} closeLabel={t.close}>
          <div className="space-y-4 pb-3">
            <ChoiceRows
              label={t.menuRole}
              hideLabel
              value={nextRole}
              onChange={(role) => setPending({ userId: target.id, kind: 'role', role })}
              options={options.map((role) => ({ value: role, label: dictionary.roles[role], detail: t.hints[role], disabled: busy }))}
            />
            {changes && (
              <p role="status" className="text-sm">
                {formatMessage(t.effects[roleChangeEffect(target.role, nextRole)], { name, role: dictionary.roles[nextRole] })}
              </p>
            )}
            {changes && warning && <p className="text-sm text-warning">{`${only.title}: ${warning}`}</p>}
            {!options.includes('dm') && <p className="text-xs text-fg-secondary">{t.dmsByOwner}</p>}
            <div className="flex flex-col items-center gap-1 pt-1">
              <Button
                variant={warning ? 'danger' : 'primary'}
                className="w-full max-w-80"
                busy={busy}
                disabled={!changes || onlyTheirs === null}
                onClick={() => void run(() => changeMemberRole(campaignId, target.id, nextRole), formatMessage(t.saved, { name, role: dictionary.roles[nextRole] }))}
              >
                {warning ? only.change : t.apply[nextRole]}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={close}>
                {t.cancel}
              </Button>
              {actor && mayRemoveMember(actor, target) && (
                <Button variant="danger" disabled={busy} onClick={() => setPending({ userId: target.id, kind: 'remove' })}>
                  {t.remove}
                </Button>
              )}
            </div>
          </div>
        </Dialog>
      )}
      <ConfirmDialog
        open={target !== undefined && pending?.kind === 'remove'}
        title={formatMessage(t.removeTitle, { name })}
        points={warning ? [{ icon: 'warning', title: only.title, text: warning }] : []}
        keepLabel={t.keep}
        label={warning ? only.remove : t.removeButton}
        closeLabel={t.close}
        busy={busy || onlyTheirs === null}
        onConfirm={() => target && void run(() => removeMember(campaignId, target.id), formatMessage(t.removed, { name }))}
        onClose={close}
      >
        {formatMessage(t.removeText, { name })}
      </ConfirmDialog>
      <ConfirmDialog
        open={leaving && !blocked}
        title={t.leaveTitle}
        keepLabel={t.stay}
        label={t.leaveConfirm}
        closeLabel={t.close}
        busy={busy || onlyMine === null}
        onConfirm={() => void leave()}
        onClose={() => setLeaving(false)}
      >
        {actor?.role === 'owner' ? `${t.leaveText} ${formatMessage(t.leaveOwner, { name: nameOf(deputy) })}` : t.leaveText}
      </ConfirmDialog>
      <Dialog open={leaving && blocked} size="sm" title={t.leaveNotYet} onClose={() => setLeaving(false)} closeLabel={t.close}>
        <div className="space-y-4 pb-3">
          <p className="text-sm">{only.mine}</p>
          <div className="flex justify-center">
            <Button variant="primary" className="w-full max-w-80" onClick={() => setLeaving(false)}>
              {t.stay}
            </Button>
          </div>
        </div>
      </Dialog>

      {crown?.kind === 'gold' && actor && (
        <PassCrownDialog
          campaignId={campaignId}
          candidates={[crown.member]}
          deputyId={deputy?.id ?? null}
          deputyName={deputy ? nameOf(deputy) : null}
          dictionary={dictionary}
          onClose={() => setCrown(null)}
          onPassed={(passedTo) => {
            // Menus and pages depend on who the owner is
            queueToast(formatMessage(dictionary.crowns.pass.done, { name: passedTo }));
            window.location.reload();
          }}
        />
      )}
      {crown?.kind === 'silver' && (
        <SilverCrownDialog
          campaignId={campaignId}
          candidates={[crown.member]}
          deputyId={deputy?.id ?? null}
          deputyName={deputy ? nameOf(deputy) : null}
          dictionary={dictionary}
          onClose={() => setCrown(null)}
          onGiven={(_id, given) => {
            showToast(formatMessage(dictionary.crowns.silver.done, { name: given }));
            setCrown(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
