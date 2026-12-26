/**
 * Members of the campaign (plan
 * documentation/20261221_plan_next_stage/03_roles.md, section 3): one list by
 * role with profile picture, crown, characters and led parties. The role
 * opens a menu for whoever may change it. Every change says first what it
 * means and is sent with a second click; the database does the rest (see
 * lib/campaign/memberRoles.ts). While only one member holds a key, it says
 * that before they go, and they can't go by themselves. Above the list DMs read when the owner is
 * away, below it everyone can leave.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import UserAvatar from '../../base/UserAvatar';
import CrownNotice from '../crowns/CrownNotice';
import CrownTag, { CROWN_CLASS } from '../crowns/CrownTag';
import { PassCrownDialog, SilverCrownDialog } from '../crowns/CrownDialogs';
import type { PartyData } from '../workspace/usePartyData';
import type { Locale } from '../../../i18n';
import '../../../i18n/parts/crowns';
import '../../../i18n/parts/onlyKey';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import { changeMemberRole, fetchCrowns, removeMember, setDeputy, type Crowns } from '../../../lib/campaign/crowns';
import { fetchOnlyKeys } from '../../../lib/campaign/onlyKeys';
import { CAMPAIGN_ROLE_ICONS, shownRole } from '../../../lib/campaign/roles';
import { ASSIGNABLE_ROLES, assignableRoles, mayLeaveCampaign, mayRemoveMember, roleChangeEffect, type AssignableRole } from '../../../lib/campaign/memberRoles';
import { fetchRoster, EMPTY_ROSTER, type Roster } from '../../../lib/campaign/roster';
import { hasCampaignRight, isCampaignDm, ROLE_HIERARCHY } from '../../../lib/rbac';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { CampaignKeyKind } from '../../../types/database.types';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { errorTone, shownMessage } from '../../../lib/ui/serverMessage';
import { queueToast, showToast } from '../../../lib/ui/toast';

interface Props {
  campaignId: string;
  campaignTitle: string;
  userId: string;
  members: CampaignPlayer[];
  records: CampaignCharacterRecord[];
  parties: PartyData;
  /** Character names from the opened cards */
  characterName: (id: string) => string | null;
  /** Member to scroll to and mark (from "Change role" elsewhere) */
  focus: string | null;
  onChanged: () => void;
  lang: Locale;
  dictionary: TranslationDictionary;
}

/** What waits for its second click below a member's row */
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

/** The consequence of a change and its two buttons */
function Consequence({ text, warning = null, label, danger = false, ready = true, busy, onCancel, onConfirm, cancelLabel }: { text: string; warning?: string | null; label: string; danger?: boolean; ready?: boolean; busy: boolean; onCancel: () => void; onConfirm: () => void; cancelLabel: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle bg-surface-sunken px-4 py-3" role="status">
      <p className="flex min-w-0 flex-1 basis-64 gap-2 text-xs text-fg-secondary">
        <Icon name="info" className="mt-0.5 shrink-0 text-accent" />
        {text}
      </p>
      {warning && (
        <Alert tone="warning" className="basis-full text-xs">
          {warning}
        </Alert>
      )}
      <div className="ml-auto flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button size="sm" variant={danger ? 'danger' : 'primary'} icon={danger ? undefined : 'check'} busy={busy} disabled={!ready} onClick={onConfirm}>
          {label}
        </Button>
      </div>
    </div>
  );
}

export default function MembersPanel({ campaignId, campaignTitle, userId, members, records, parties, characterName, focus, onChanged, lang, dictionary }: Props) {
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

  const goesFrom = members.find((member) => member.id === pending?.userId);
  const asksKeys = isDm && goesFrom && (pending?.kind === 'remove' || (isCampaignDm(goesFrom.role) && pending?.kind === 'role' && !isCampaignDm(pending.role)));
  const onlyTheirs = useOnlyKeys(campaignId, asksKeys ? goesFrom.id : null);
  const onlyMine = useOnlyKeys(campaignId, leaving && isDm ? userId : null);

  const nameOf = (member: CampaignPlayer | undefined) => member?.name || dictionary.players.unnamedMember;
  const memberName = (id: string) => nameOf(members.find((member) => member.id === id));
  const deputy = members.find((member) => member.deputy);

  const refresh = () => {
    onChanged();
    reloadCrowns();
  };
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      showToast(done);
      setPending(null);
      refresh();
    } catch (err) {
      showToast(shownMessage(err, t.errors.failed), errorTone(err));
    } finally {
      setBusy(false);
    }
  };
  const leave = async () => {
    setBusy(true);
    try {
      await removeMember(campaignId, userId);
      queueToast(t.left);
      window.location.assign('/dashboard');
    } catch (err) {
      showToast(shownMessage(err, t.errors.failed), errorTone(err));
      setBusy(false);
    }
  };

  const menuOf = (member: CampaignPlayer): ActionMenuItem[] => {
    if (!actor) return [];
    const options = assignableRoles(actor, member);
    const items: ActionMenuItem[] = options.map((role, index) => ({
      id: role,
      label: dictionary.roles[role],
      icon: CAMPAIGN_ROLE_ICONS[role],
      hint: t.hints[role],
      selected: role === member.role,
      onSelect: () => setPending(role === member.role ? null : { userId: member.id, kind: 'role', role }),
      ...(index === options.length - 1 && !options.includes('dm') ? { note: t.dmsByOwner } : {}),
    }));
    if (givesCrowns && member.role === 'dm') {
      items.push(
        { id: 'owner', label: t.makeOwner, icon: 'crown', iconClassName: CROWN_CLASS.gold, separated: true, onSelect: () => setCrown({ kind: 'gold', member }) },
        member.deputy
          ? { id: 'no-deputy', label: t.takeDeputy, icon: 'crown', iconClassName: CROWN_CLASS.silver, onSelect: () => void run(() => setDeputy(campaignId, null), dictionary.crowns.silver.takenBack) }
          : { id: 'deputy', label: t.makeDeputy, icon: 'crown', iconClassName: CROWN_CLASS.silver, onSelect: () => setCrown({ kind: 'silver', member }) },
      );
    }
    if (mayRemoveMember(actor, member)) {
      items.push({ id: 'remove', label: t.remove, icon: 'user-minus', tone: 'danger', separated: true, onSelect: () => setPending({ userId: member.id, kind: 'remove' }) });
    }
    return items;
  };

  const row = (member: CampaignPlayer) => {
    const name = nameOf(member);
    const role = shownRole(member.role);
    const own = records.filter((record) => record.owner.id === member.id && !record.reserve);
    const names = own.map((record) => characterName(record.id)).filter((value): value is string => Boolean(value));
    const led = own.flatMap((record) => leads(record.id));
    const items = menuOf(member);
    const change = pending?.userId === member.id ? pending : null;
    const nextRole = change?.kind === 'role' ? change.role : null;
    // A change of role takes only the DM key away
    const taken = change ? (onlyTheirs ?? []).filter((kind) => !nextRole || kind === 'dm') : [];
    const warning = taken.length > 0 ? formatMessage(only[taken.includes('campaign') ? 'campaign' : 'dm'], { name }) : null;
    return (
      <li key={member.id} id={`member-${member.id}`} className={focus === member.id ? 'bg-surface-hover' : undefined}>
        <div className="flex items-center gap-3 px-4 py-3">
          <UserAvatar src={member.avatarUrl} name={name} size="md" />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 truncate font-semibold text-fg">{name}</span>
              {member.id === userId && <span className="text-2xs text-fg-muted">({t.you})</span>}
              {member.role === 'owner' && <CrownTag kind="gold" label={dictionary.crowns.owner} />}
              {member.deputy && <CrownTag kind="silver" label={dictionary.crowns.deputy} />}
            </p>
            <p className="flex flex-wrap items-center gap-x-3 text-xs text-fg-muted">
              <span>{own.length === 0 ? (role === 'guest' ? t.watches : t.noCharacter) : names.length > 0 ? names.join(', ') : own.length === 1 ? t.oneCharacter : formatMessage(t.characters, { count: own.length })}</span>
              {led.map((party) => (
                <span key={party} className="inline-flex items-center gap-1 text-accent">
                  <Icon name="flag" />
                  {formatMessage(t.leads, { party })}
                </span>
              ))}
            </p>
          </div>
          {items.length > 0 ? (
            <ActionMenu
              label={formatMessage(t.roleLabel, { name })}
              heading={t.menuRole}
              items={items}
              busy={busy && change !== null}
              disabled={busy}
              trigger={{ icon: 'chevron-down', className: 'realm-btn realm-btn--secondary realm-btn--sm whitespace-nowrap', text: dictionary.roles[nextRole ?? role], leading: CAMPAIGN_ROLE_ICONS[nextRole ?? role] }}
            />
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-fg-secondary">
              <Icon name={CAMPAIGN_ROLE_ICONS[role]} />
              {dictionary.roles[role]}
            </span>
          )}
        </div>
        {change && (
          <Consequence
            text={nextRole ? formatMessage(t.effects[roleChangeEffect(member.role, nextRole)], { name, role: dictionary.roles[nextRole] }) : formatMessage(t.removeText, { name })}
            warning={warning}
            label={warning ? only[nextRole ? 'change' : 'remove'] : nextRole ? t.apply[nextRole] : t.removeButton}
            danger={!nextRole || warning !== null}
            ready={onlyTheirs !== null}
            busy={busy}
            cancelLabel={t.cancel}
            onCancel={() => setPending(null)}
            onConfirm={() =>
              void (nextRole
                ? run(() => changeMemberRole(campaignId, member.id, nextRole), formatMessage(t.saved, { name, role: dictionary.roles[nextRole] }))
                : run(() => removeMember(campaignId, member.id), formatMessage(t.removed, { name })))
            }
          />
        )}
      </li>
    );
  };

  const sorted = [...members].sort((a, b) => ROLE_HIERARCHY[a.role] - ROLE_HIERARCHY[b.role] || Number(b.deputy) - Number(a.deputy) || compareLabels(nameOf(a), nameOf(b), lang));
  const canLeave = actor ? mayLeaveCampaign(actor.role, deputy !== undefined) : false;

  return (
    <section className="space-y-4" aria-labelledby="players-members">
      <p id="players-members" className="max-w-3xl text-sm text-fg-secondary">
        {t.intro}
        {!isDm && ` ${t.readOnly}`}
      </p>
      {crowns && isDm && <CrownNotice campaignId={campaignId} campaignTitle={campaignTitle} userId={userId} crowns={crowns} nameOf={memberName} lang={lang} dictionary={dictionary} onChanged={refresh} />}
      <div className="rounded-xl border border-line bg-surface">
        {ASSIGNABLE_ROLES.map((role) => {
          const group = sorted.filter((member) => shownRole(member.role) === role);
          if (group.length === 0) return null;
          return (
            <section key={role} aria-labelledby={`members-${role}`} className="group/role">
              <h3 id={`members-${role}`} className="flex items-baseline gap-2 border-b border-line-subtle bg-surface-sunken px-4 py-2 text-xs font-semibold text-fg-secondary group-first/role:rounded-t-xl">
                {t.groups[role]}
                <span className="font-normal text-fg-muted">{group.length}</span>
              </h3>
              <ul className="divide-y divide-line-subtle">{group.map(row)}</ul>
            </section>
          );
        })}
      </div>

      {actor && (
        <div className="space-y-2">
          <Button size="sm" variant="ghost" icon="log-out" tone="danger-hover" disabled={!canLeave || busy} aria-expanded={leaving} onClick={() => setLeaving(!leaving)}>
            {t.leave}
          </Button>
          {!canLeave && <p className="text-xs text-fg-muted">{t.leaveBlocked}</p>}
          {leaving && canLeave && onlyMine && onlyMine.length > 0 && <Alert tone="warning">{only.mine}</Alert>}
          {leaving && canLeave && !onlyMine?.length && (
            <div className="overflow-hidden rounded-xl border border-line">
              <Consequence
                text={actor.role === 'owner' ? `${t.leaveText} ${formatMessage(t.leaveOwner, { name: nameOf(deputy) })}` : t.leaveText}
                label={t.leaveConfirm}
                ready={onlyMine !== null}
                danger
                busy={busy}
                cancelLabel={t.cancel}
                onCancel={() => setLeaving(false)}
                onConfirm={() => void leave()}
              />
            </div>
          )}
        </div>
      )}

      {crown?.kind === 'gold' && actor && (
        <PassCrownDialog
          campaignId={campaignId}
          candidates={[crown.member]}
          deputyId={deputy?.id ?? null}
          deputyName={deputy ? nameOf(deputy) : null}
          me={actor}
          dictionary={dictionary}
          onClose={() => setCrown(null)}
          onPassed={(name) => {
            // Menus and pages depend on who the owner is
            queueToast(formatMessage(dictionary.crowns.pass.done, { name }));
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
          onGiven={(_id, name) => {
            showToast(formatMessage(dictionary.crowns.silver.done, { name }));
            setCrown(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}
