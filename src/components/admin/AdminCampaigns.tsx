/**
 * Admin console: campaign infrastructure (audit fix WP-02, finding F-A7-10).
 * Search by title or owner, suspend with a reason in a dialog, lift a
 * suspension. Admins see metadata and quotas only, never campaign content.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SearchField from '../base/SearchField';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { ServerMessageError } from '../../lib/ui/serverMessage';
import { showFailure, showToast } from '../../lib/ui/toast';
import { postAdmin } from './adminFetch';

export interface AdminCampaignRow {
  id: string;
  title: string;
  ownerUsername: string | null;
  memberCount: number;
  storageBytes: number;
  isSuspended: boolean;
  isArchived: boolean;
  suspensionReason: string | null;
}

interface AdminCampaignsProps {
  campaigns: AdminCampaignRow[];
  seatLimit: number;
  locale: string;
  labels: TranslationDictionary['admin'];
}

const REASON_MAX = 500;

export default function AdminCampaigns({ campaigns: initialCampaigns, seatLimit, locale, labels }: AdminCampaignsProps) {
  const text = labels.campaignsSection;
  const messages = labels.messages;
  const [campaigns, setCampaigns] = useState(initialCampaigns);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<AdminCampaignRow | null>(null);
  const [reason, setReason] = useState('');
  const megabytes = useMemo(() => new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), [locale]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return campaigns;
    return campaigns.filter((campaign) => [campaign.title, campaign.ownerUsername ?? ''].some((value) => value.toLowerCase().includes(needle)));
  }, [campaigns, query]);

  const update = (id: string, change: Partial<AdminCampaignRow>) =>
    setCampaigns((current) => current.map((campaign) => (campaign.id === id ? { ...campaign, ...change } : campaign)));

  async function run(id: string, url: string, payload: Record<string, unknown>, fallback: string): Promise<boolean> {
    setBusyId(id);
    try {
      const result = await postAdmin(url, payload);
      if (!result.ok) {
        showFailure(new ServerMessageError(result.message ?? '', result.status), fallback);
        return false;
      }
      return true;
    } catch (err) {
      console.error('[admin] Campaign action failed:', err instanceof Error ? err.name : 'unknown');
      showToast(fallback, 'danger');
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function confirmSuspend() {
    if (!suspendTarget) return;
    const target = suspendTarget;
    const finalReason = reason.trim() || messages.suspendReasonDefault;
    const ok = await run(target.id, '/api/admin/campaigns/suspend', { campaignId: target.id, reason: finalReason }, messages.suspendError);
    if (!ok) return;
    update(target.id, { isSuspended: true, suspensionReason: finalReason });
    setSuspendTarget(null);
    showToast(formatMessage(messages.suspendSuccess, { title: target.title }), 'success');
  }

  async function unsuspend(campaign: AdminCampaignRow) {
    if (!(await run(campaign.id, '/api/admin/campaigns/unsuspend', { campaignId: campaign.id }, messages.unsuspendError))) return;
    update(campaign.id, { isSuspended: false, suspensionReason: null });
    showToast(messages.unsuspendSuccess, 'success');
  }

  return (
    <div className="space-y-4">
      <SearchField
        label={text.searchLabel}
        hideLabel
        value={query}
        onChange={setQuery}
        placeholder={text.searchPlaceholder}
        clearLabel={text.clearSearch}
        className="w-full sm:w-72"
      />

      {visible.length === 0 ? (
        <div className="rounded-xl border border-line-subtle bg-surface-sunken p-6 text-center">
          <p className="font-serif font-bold text-fg">{text.emptyCampaignsTitle}</p>
          <p className="mt-1 text-xs text-fg-muted">{text.emptyCampaignsDesc}</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {visible.map((campaign) => {
            const busy = busyId === campaign.id;
            return (
              <li
                key={campaign.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-line-subtle bg-canvas p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-serif text-sm font-bold text-fg">{campaign.title}</span>
                    {campaign.isSuspended && <Tag variant="danger">{text.statusSuspended}</Tag>}
                    {campaign.isArchived && <Tag variant="neutral">{text.statusArchived}</Tag>}
                  </div>
                  <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
                    <li>{formatMessage(text.ownerLabel, { owner: campaign.ownerUsername ?? text.unknownOwner })}</li>
                    <li>{formatMessage(text.seatsQuota, { occupied: campaign.memberCount, max: seatLimit })}</li>
                    <li>{formatMessage(text.storageUsage, { size: megabytes.format(campaign.storageBytes / (1024 * 1024)) })}</li>
                  </ul>
                  {campaign.suspensionReason && (
                    <p className="text-2xs text-danger">{formatMessage(text.reasonLabel, { reason: campaign.suspensionReason })}</p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                  {campaign.isSuspended ? (
                    <Button variant="primary" size="sm" busy={busy} disabled={busyId !== null && !busy} onClick={() => unsuspend(campaign)}>
                      {text.unsuspendCampaignBtn}
                    </Button>
                  ) : (
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={busyId !== null}
                      onClick={() => {
                        setReason(messages.suspendReasonDefault);
                        setSuspendTarget(campaign);
                      }}
                    >
                      {text.suspendCampaignBtn}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={suspendTarget !== null}
        title={text.suspendConfirmTitle}
        description={suspendTarget ? formatMessage(text.suspendConfirmText, { title: suspendTarget.title }) : undefined}
        onClose={() => setSuspendTarget(null)}
        closeLabel={text.cancel}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setSuspendTarget(null)}>
              {text.cancel}
            </Button>
            <Button variant="danger" size="sm" busy={suspendTarget !== null && busyId === suspendTarget.id} onClick={confirmSuspend}>
              {text.confirmSuspendBtn}
            </Button>
          </>
        }
      >
        <TextField label={text.suspendReasonLabel} value={reason} onChange={setReason} rows={3} maxLength={REASON_MAX} />
      </Dialog>
    </div>
  );
}
