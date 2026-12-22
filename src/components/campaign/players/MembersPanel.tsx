/**
 * Members of the campaign with their roles (plan
 * documentation/20261219_plan_ui_feedback_round.md, 2.2): profile picture,
 * name, role and characters for everyone; the owner and co-owners change
 * roles here. A change is confirmed with what it means for the keys before
 * it is sent; the database does the rest (see lib/campaign/memberRoles.ts).
 */
import { apiFetch } from '../../../lib/api/request';
import { useState } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import SelectField from '../../base/SelectField';
import UserAvatar from '../../base/UserAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignRole } from '../../../types/database.types';
import { CAMPAIGN_ROLE_ICONS } from '../../../lib/campaign/roles';
import { ROLE_HIERARCHY } from '../../../lib/rbac';
import { assignableRoles, roleChangeEffect, type AssignableRole } from '../../../lib/campaign/memberRoles';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';

interface Props {
  campaignId: string;
  userId: string;
  members: CampaignPlayer[];
  records: CampaignCharacterRecord[];
  /** Character names from the opened cards */
  characterName: (id: string) => string | null;
  /** Member to scroll to and mark (from "Change role" elsewhere) */
  focus: string | null;
  onChanged: () => void;
  dictionary: TranslationDictionary;
}

async function changeRole(campaignId: string, userId: string, role: AssignableRole, fallback: string): Promise<void> {
  const response = await apiFetch(`/api/campaigns/${campaignId}/members`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, role }),
  });
  const body = (await response.json().catch(() => null)) as { success?: boolean; error?: string } | null;
  if (!response.ok || !body?.success) throw new Error(body?.error || fallback);
}

export default function MembersPanel({ campaignId, userId, members, records, characterName, focus, onChanged, dictionary }: Props) {
  const t = dictionary.players.members;
  const roleName = (role: CampaignRole) => dictionary.roles[role];
  const actor = members.find((member) => member.id === userId);
  const canManage = actor ? assignableRoles(actor, { id: '', role: 'guest' }).length > 0 : false;
  /** Pending change, shown with its consequence before it is sent */
  const [pending, setPending] = useState<{ userId: string; role: AssignableRole } | null>(null);
  const [busy, setBusy] = useState(false);

  const sorted = [...members].sort((a, b) => ROLE_HIERARCHY[a.role] - ROLE_HIERARCHY[b.role] || a.name.localeCompare(b.name));

  const apply = async (member: CampaignPlayer, role: AssignableRole) => {
    setBusy(true);
    try {
      await changeRole(campaignId, member.id, role, t.errors.failed);
      showToast(formatMessage(t.saved, { name: member.name || dictionary.players.unnamedMember, role: roleName(role) }));
      setPending(null);
      onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.errors.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4" aria-labelledby="players-members">
      <p id="players-members" className="max-w-3xl text-sm text-fg-secondary">
        {t.intro}
      </p>
      {!canManage && <p className="text-xs text-fg-muted">{t.readOnly}</p>}
      <ul className="grid gap-3 md:grid-cols-2">
        {sorted.map((member) => {
          const name = member.name || dictionary.players.unnamedMember;
          const own = records.filter((record) => record.owner.id === member.id && !record.reserve);
          const names = own.map((record) => characterName(record.id)).filter((value): value is string => Boolean(value));
          const options = actor ? assignableRoles(actor, member) : [];
          const change = pending?.userId === member.id ? pending : null;
          return (
            <li
              key={member.id}
              id={`member-${member.id}`}
              className={`rounded-xl border bg-surface p-4 space-y-3 ${focus === member.id ? 'border-line-gold' : 'border-line'}`}
            >
              <div className="flex items-center gap-3">
                <UserAvatar src={member.avatarUrl} name={name} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-fg">
                    {name}
                    {member.id === userId && <span className="ml-2 text-2xs font-normal text-fg-muted">({t.you})</span>}
                  </p>
                  <p className="truncate text-xs text-fg-muted">
                    {own.length === 0 ? t.noCharacter : names.length > 0 ? names.join(', ') : own.length === 1 ? t.oneCharacter : formatMessage(t.characters, { count: own.length })}
                  </p>
                </div>
                {options.length === 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-line-gold bg-gold/10 px-2 py-0.5 text-2xs font-medium text-gold">
                    <Icon name={CAMPAIGN_ROLE_ICONS[member.role]} />
                    {roleName(member.role)}
                  </span>
                )}
              </div>
              {options.length > 0 && (
                <SelectField
                  label={formatMessage(t.roleLabel, { name })}
                  hideLabel
                  value={change?.role ?? (member.role as AssignableRole)}
                  options={options.map((role) => ({ value: role, label: roleName(role) }))}
                  disabled={busy}
                  onChange={(role) => setPending(role === member.role ? null : { userId: member.id, role })}
                />
              )}
              {change && (
                <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3 space-y-3" role="status">
                  <p className="flex gap-2 text-xs text-fg-secondary">
                    <Icon name="info" className="mt-0.5 shrink-0 text-accent" />
                    {formatMessage(t.effects[roleChangeEffect(member.role, change.role)], { name, role: roleName(change.role) })}
                  </p>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPending(null)}>
                      {t.cancel}
                    </Button>
                    <Button size="sm" variant="primary" icon="check" busy={busy} onClick={() => void apply(member, change.role)}>
                      {t.apply}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
