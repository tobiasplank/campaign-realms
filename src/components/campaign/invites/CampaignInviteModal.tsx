/**
 * CampaignInviteModal: owners and co-owners create, copy and revoke invite
 * links. Opened by the window event "open-campaign-invites".
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import { de } from '../../../i18n/de';
import { en } from '../../../i18n/en';
import {
  DEFAULT_INVITE_EXPIRY_DAYS,
  INVITE_EXPIRY_DAYS,
  INVITE_MAX_USES,
  INVITE_ROLES,
  formatInviteCode,
  invitePath,
} from '../../../lib/campaign/invites';
import { CAMPAIGN_ROLE_ICONS } from '../../../lib/campaign/roles';
import { formatMessage } from '../../../lib/ui/format';
import type { CampaignInvite, InviteRole } from '../../../types/database.types';

type ActiveInvite = Omit<CampaignInvite, 'campaign_id' | 'created_by'>;
type ExpiryDays = (typeof INVITE_EXPIRY_DAYS)[number];
type MaxUses = (typeof INVITE_MAX_USES)[number];

interface Props {
  campaignId: string;
  lang?: 'de' | 'en';
}

const COPY_FEEDBACK_MS = 2000;

export default function CampaignInviteModal({ campaignId, lang = 'en' }: Props) {
  const i18n = lang === 'de' ? de : en;
  const t = i18n.invites.manage;
  const apiBase = `/api/campaigns/${campaignId}/invites`;

  const [isOpen, setIsOpen] = useState(false);
  const [invites, setInvites] = useState<ActiveInvite[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [role, setRole] = useState<InviteRole>('player');
  const [expiresInDays, setExpiresInDays] = useState<ExpiryDays>(DEFAULT_INVITE_EXPIRY_DAYS);
  const [maxUses, setMaxUses] = useState<MaxUses>(null);

  const errorFor = (code: string | undefined, fallback: string) => (code === 'forbidden' ? t.forbidden : fallback);

  const loadInvites = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiBase);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      setInvites(data.invites);
    } catch (err) {
      setError(errorFor((err as Error).message, t.loadError));
    } finally {
      setLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    const open = () => setIsOpen(true);
    window.addEventListener('open-campaign-invites', open);
    return () => window.removeEventListener('open-campaign-invites', open);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    loadInvites();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setIsOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, loadInvites]);

  const createInvite = async () => {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(apiBase, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, expiresInDays, maxUses }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      setInvites((current) => [data.invite, ...current]);
      copyLink(data.invite);
    } catch (err) {
      setError(errorFor((err as Error).message, t.createError));
    } finally {
      setCreating(false);
    }
  };

  const revokeInvite = async (invite: ActiveInvite) => {
    setRevokingId(invite.id);
    setError(null);
    try {
      const res = await fetch(`${apiBase}/${invite.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      setInvites((current) => current.filter((item) => item.id !== invite.id));
    } catch (err) {
      setError(errorFor((err as Error).message, t.revokeError));
    } finally {
      setRevokingId(null);
    }
  };

  const copyLink = async (invite: ActiveInvite) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${invitePath(invite.code)}`);
      setCopiedId(invite.id);
      window.setTimeout(() => setCopiedId((id) => (id === invite.id ? null : id)), COPY_FEEDBACK_MS);
    } catch {
      // Clipboard can be unavailable (insecure context); the code stays visible to copy by hand.
    }
  };

  if (!isOpen) return null;

  const dateFormat = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const roleOptions = INVITE_ROLES.map((value) => ({ value, label: i18n.roles[value] }));
  const expiryOptions = INVITE_EXPIRY_DAYS.map((value) => ({ value, label: t.expiry[`d${value}`] }));
  const usesOptions = INVITE_MAX_USES.map((value) => ({ value, label: value === null ? t.uses.unlimited : t.uses[`u${value}`] }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="fixed inset-0 bg-canvas/85 backdrop-blur-md" onClick={() => setIsOpen(false)} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="campaign-invite-title"
        className="relative w-full max-w-xl rounded-2xl border border-line-accent bg-surface shadow-2xl text-fg select-text"
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-line-subtle">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center bg-brand/15 border border-line-accent text-accent">
              <Icon name="user-plus" />
            </span>
            <div>
              <h2 id="campaign-invite-title" className="font-serif font-bold text-lg text-heading">
                {t.title}
              </h2>
              <p className="text-xs text-fg-muted mt-0.5">{t.subtitle}</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" icon="close" aria-label={t.close} title={t.close} onClick={() => setIsOpen(false)} />
        </div>

        <div className="px-6 py-5 space-y-5">
          {error && <Alert tone="danger">{error}</Alert>}

          <div className="space-y-4">
            {[
              { label: t.roleLabel, control: <SegmentedControl label={t.roleLabel} options={roleOptions} value={role} onChange={setRole} /> },
              { label: t.expiryLabel, control: <SegmentedControl label={t.expiryLabel} options={expiryOptions} value={expiresInDays} onChange={setExpiresInDays} /> },
              { label: t.usesLabel, control: <SegmentedControl label={t.usesLabel} options={usesOptions} value={maxUses} onChange={setMaxUses} /> },
            ].map(({ label, control }) => (
              <div key={label} className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-fg-secondary">{label}</span>
                {control}
              </div>
            ))}
          </div>

          <Button variant="primary" icon="link" fullWidth busy={creating} onClick={createInvite}>
            {creating ? t.creating : t.create}
          </Button>

          <div className="pt-4 border-t border-line-subtle space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-secondary">{t.activeHeading}</h3>

            {loading ? (
              <div className="flex justify-center py-4 text-fg-muted">
                <Icon name="loader" className="animate-spin" />
              </div>
            ) : invites.length === 0 ? (
              <p className="text-sm text-fg-muted py-2">{t.empty}</p>
            ) : (
              <ul className="space-y-2">
                {invites.map((invite) => (
                  <li key={invite.id} className="p-3 rounded-xl bg-surface-sunken border border-line-subtle flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold tracking-widest text-accent select-all">{formatInviteCode(invite.code)}</span>
                        <span className="inline-flex items-center gap-1 text-2xs font-semibold text-fg-secondary">
                          <Icon name={CAMPAIGN_ROLE_ICONS[invite.role]} />
                          {i18n.roles[invite.role]}
                        </span>
                      </div>
                      <p className="text-2xs text-fg-muted flex flex-wrap gap-x-3">
                        <span className="inline-flex items-center gap-1">
                          <Icon name="clock" />
                          {formatMessage(t.expiresAt, { date: dateFormat.format(new Date(invite.expires_at)) })}
                        </span>
                        <span>
                          {invite.max_uses === null
                            ? formatMessage(t.usesUnlimited, { used: invite.use_count })
                            : formatMessage(t.usesLimited, { used: invite.use_count, max: invite.max_uses })}
                        </span>
                      </p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <Button size="sm" icon={copiedId === invite.id ? 'check' : 'copy'} onClick={() => copyLink(invite)}>
                        {copiedId === invite.id ? t.copied : t.copyLink}
                      </Button>
                      <Button size="sm" variant="danger" icon="trash" busy={revokingId === invite.id} onClick={() => revokeInvite(invite)}>
                        {t.revoke}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
