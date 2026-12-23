/**
 * CampaignInviteModal: DMs create, copy and revoke invite
 * links. Opened by the window event "open-campaign-invites"; built on the
 * native `Dialog`, so focus stays inside and returns to the opener.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Dialog from '../../base/Dialog';
import EmptyArt from '../../base/EmptyArt';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/crowns';
import InviteCover, { type InviteCoverData } from './InviteCover';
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
import { showToast } from '../../../lib/ui/toast';
import { OPEN_INVITES_EVENT } from '../../../lib/ui/campaignEvents';
import type { CampaignInvite, InviteRole } from '../../../types/database.types';
import { fetchWire, type ErrorFactory } from '../../../lib/api/client';
import { arr, int, looseObject, nullable, obj, oneOf, raw, str, type Parser } from '../../../lib/api/wire';

type ActiveInvite = Omit<CampaignInvite, 'campaign_id' | 'created_by'>;

/** The invite routes answer dictionary codes in `error` ([CODE-6] exception for invite routes) */
class InviteError extends Error {
  constructor(readonly code: string | undefined) {
    super('invite request failed');
  }
}

const inviteError: ErrorFactory = (_status, code) => new InviteError(code);
const inviteWire: Parser<ActiveInvite> = obj({
  id: str,
  code: str,
  role: oneOf(['dm', 'player', 'guest'] as const),
  expires_at: str,
  max_uses: nullable(int),
  use_count: int,
  revoked_at: nullable(str),
  created_at: str,
});
const codeOf = (err: unknown) => (err instanceof InviteError ? err.code : undefined);
type ExpiryDays = (typeof INVITE_EXPIRY_DAYS)[number];
type MaxUses = (typeof INVITE_MAX_USES)[number];

interface Props {
  campaignId: string;
  lang?: 'de' | 'en';
  /** Title and cover as guests see them on the invite */
  title: string;
  cover: InviteCoverData;
  /** Only the owner invites DMs */
  canInviteDms: boolean;
}

export default function CampaignInviteModal({ campaignId, lang = 'en', title, cover, canInviteDms }: Props) {
  const i18n = getTranslations(lang);
  const t = i18n.invites.manage;
  const apiBase = `/api/campaigns/${campaignId}/invites`;

  const [isOpen, setIsOpen] = useState(false);
  const [invites, setInvites] = useState<ActiveInvite[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [role, setRole] = useState<InviteRole>('player');
  const [expiresInDays, setExpiresInDays] = useState<ExpiryDays>(DEFAULT_INVITE_EXPIRY_DAYS);
  const [maxUses, setMaxUses] = useState<MaxUses>(null);

  const errorFor = useCallback((code: string | undefined, fallback: string) => (code === 'forbidden' ? t.forbidden : fallback), [t.forbidden]);

  const loadInvites = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWire(apiBase, undefined, looseObject({ invites: arr(inviteWire) }), inviteError, { requireSuccess: true });
      setInvites(data.invites);
    } catch (err) {
      console.error('[invites] Loading invites failed:', err);
      setError(errorFor(codeOf(err), t.loadError));
    } finally {
      setLoading(false);
    }
  }, [apiBase, errorFor, t.loadError]);

  useEffect(() => {
    const open = () => setIsOpen(true);
    window.addEventListener(OPEN_INVITES_EVENT, open);
    return () => window.removeEventListener(OPEN_INVITES_EVENT, open);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    loadInvites();
  }, [isOpen, loadInvites]);

  const createInvite = async () => {
    setCreating(true);
    setError(null);
    try {
      const init = { method: 'POST', body: JSON.stringify({ role, expiresInDays, maxUses }) };
      const { invite } = await fetchWire(apiBase, init, looseObject({ invite: inviteWire }), inviteError, { requireSuccess: true });
      setInvites((current) => [invite, ...current]);
      copyLink(invite);
    } catch (err) {
      console.error('[invites] Creating an invite failed:', err);
      setError(errorFor(codeOf(err), t.createError));
    } finally {
      setCreating(false);
    }
  };

  const revokeInvite = async (invite: ActiveInvite) => {
    setRevokingId(invite.id);
    setError(null);
    try {
      await fetchWire(`${apiBase}/${invite.id}`, { method: 'DELETE' }, raw, inviteError, { requireSuccess: true });
      setInvites((current) => current.filter((item) => item.id !== invite.id));
      showToast(t.revoked);
    } catch (err) {
      console.error('[invites] Revoking an invite failed:', err);
      setError(errorFor(codeOf(err), t.revokeError));
    } finally {
      setRevokingId(null);
    }
  };

  const copyLink = async (invite: ActiveInvite) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${invitePath(invite.code)}`);
      showToast(t.copied);
    } catch (err) {
      // Clipboard can be unavailable (insecure context); the code stays visible to copy by hand
      console.error('[invites] Copying the link failed:', err);
      showToast(t.copyFailed, 'warning');
    }
  };

  const dateFormat = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const roleOptions = INVITE_ROLES.filter((value) => canInviteDms || value !== 'dm').map((value) => ({ value, label: i18n.roles[value] }));
  const expiryOptions = INVITE_EXPIRY_DAYS.map((value) => ({ value, label: t.expiry[`d${value}`] }));
  const usesOptions = INVITE_MAX_USES.map((value) => ({ value, label: value === null ? t.uses.unlimited : t.uses[`u${value}`] }));

  return (
    <Dialog open={isOpen} frame title={t.title} description={t.subtitle} onClose={() => setIsOpen(false)} closeLabel={t.close}>
        <div className="space-y-5">
          {error && <Alert tone="danger">{error}</Alert>}

          <figure className="flex flex-col gap-1.5">
            <figcaption className="text-xs font-semibold uppercase tracking-wider text-fg-secondary">{t.previewLabel}</figcaption>
            <div className="flex items-stretch overflow-hidden rounded-xl border border-line bg-surface">
              <div className="relative aspect-[16/9] w-36 shrink-0 self-center overflow-hidden bg-surface-sunken sm:w-44">
                <InviteCover {...cover} alt="" sizes="11rem" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-4 py-2">
                <p className="text-2xs font-semibold uppercase tracking-wider text-accent">{i18n.invites.join.invitedTitle}</p>
                <p className="line-clamp-2 break-words font-serif font-bold text-heading">{title}</p>
              </div>
            </div>
          </figure>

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
              <EmptyArt art="empty-invite">{t.empty}</EmptyArt>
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
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Button size="sm" icon="copy" onClick={() => copyLink(invite)}>
                        {t.copyLink}
                      </Button>
                      <ConfirmButton size="sm" variant="danger" icon="trash" confirmLabel={t.revokeConfirm} busy={revokingId === invite.id} onConfirm={() => revokeInvite(invite)}>
                        {t.revoke}
                      </ConfirmButton>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
    </Dialog>
  );
}
