/**
 * Admin area: campaigns (audit fix WP-02, redesign stage 11). Search, suspend
 * with a reason, lift a suspension. Admins see title, owner, seats and
 * storage, never campaign content ([SEC-1]).
 */
import { useState } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import EmptyArt from '../base/EmptyArt';
import SearchField from '../base/SearchField';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
import type { AdminCampaignRow } from '../../lib/admin/lists';
import { arr, bool, int, nullable, obj, str, type Parser } from '../../lib/api/wire';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import '../../styles/admin.css';
import AdminQuestion from './AdminQuestion';
import { useAdminRows } from './useAdminRows';

const REASON_MAX = 500;

const rowsWire: Parser<AdminCampaignRow[]> = arr(
  obj({ id: str, title: str, ownerUsername: nullable(str), memberCount: int, storageBytes: int, isSuspended: bool, isArchived: bool, suspensionReason: nullable(str) }),
);
const wordsOf = (campaign: AdminCampaignRow) => [campaign.title, campaign.ownerUsername];

export default function AdminCampaigns({ campaigns, total, seatLimit, lang }: { campaigns: AdminCampaignRow[]; total: number | null; seatLimit: number; lang: Locale }) {
  const labels = getTranslations(lang).admin;
  const { campaignsSection: text, messages } = labels;
  const list = useAdminRows({ rows: campaigns, total, url: '/api/admin/campaigns', rowsParser: rowsWire, answerKey: 'campaigns', words: wordsOf });
  const [asked, setAsked] = useState<AdminCampaignRow | null>(null);
  const [reason, setReason] = useState('');
  const megabytes = new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const whole = new Intl.NumberFormat(lang);

  const suspend = async (campaign: AdminCampaignRow) => {
    const said = reason.trim() || messages.suspendReasonDefault;
    if (!(await list.act(campaign.id, '/api/admin/campaigns/suspend', { campaignId: campaign.id, reason: said }, messages.suspendError))) return;
    list.change(campaign.id, { isSuspended: true, suspensionReason: said });
    setAsked(null);
    showToast(formatMessage(messages.suspendSuccess, { title: campaign.title }), 'success');
  };
  const lift = async (campaign: AdminCampaignRow) => {
    if (!(await list.act(campaign.id, '/api/admin/campaigns/unsuspend', { campaignId: campaign.id }, messages.unsuspendError))) return;
    list.change(campaign.id, { isSuspended: false, suspensionReason: null });
    showToast(messages.unsuspendSuccess, 'success');
  };

  const actionOf = (campaign: AdminCampaignRow): ActionMenuItem =>
    campaign.isSuspended
      ? { id: 'lift', icon: 'lock-open', label: text.unsuspendCampaignBtn, onSelect: () => void lift(campaign) }
      : {
          id: 'suspend',
          icon: 'lock',
          tone: 'danger',
          label: text.suspendCampaignBtn,
          hint: text.suspendHint,
          onSelect: () => {
            setReason(messages.suspendReasonDefault);
            setAsked(campaign);
          },
        };

  return (
    <div className="space-y-3">
      <SearchField label={text.searchLabel} hideLabel value={list.query} onChange={list.setQuery} placeholder={text.searchPlaceholder} clearLabel={text.clearSearch} className="realm-admin__search" />

      {list.hasFailed && (
        <Alert
          tone="danger"
          action={
            <Button size="sm" variant="ghost" onClick={list.retry}>
              {labels.retry}
            </Button>
          }
        >
          {labels.usersSection.searchFailed}
        </Alert>
      )}
      {list.visible.length === 0 && !list.searching && !list.hasFailed && (
        <EmptyArt size="stage" title={text.emptyCampaignsTitle}>
          {text.emptyCampaignsDesc}
        </EmptyArt>
      )}
      {list.visible.length > 0 && (
        <div role="table" aria-label={text.table} className="realm-admin-table realm-admin-table--campaigns text-xs">
          <div role="rowgroup" className="sr-only xl:not-sr-only">
            <div role="row" className="px-4 text-2xs text-fg-secondary">
              <span role="columnheader">{text.colCampaign}</span>
              <span role="columnheader">{text.colOwner}</span>
              <span role="columnheader">{text.colSeats}</span>
              <span role="columnheader">{text.colStorage}</span>
              <span role="columnheader">{text.colState}</span>
              <span role="columnheader" className="sr-only">
                {text.colActions}
              </span>
            </div>
          </div>
          <div role="rowgroup" className="realm-surface realm-list-rule px-4">
            {list.visible.map((campaign) => {
              const action = actionOf(campaign);
              const storage = megabytes.format(campaign.storageBytes / (1024 * 1024));
              const isNormal = !campaign.isSuspended && !campaign.isArchived;
              return (
                <div role="row" key={campaign.id} data-admin-row={campaign.id}>
                  <div role="cell">
                    <strong className="font-serif text-lg leading-tight font-medium">{campaign.title}</strong>
                  </div>
                  <div role="cell" className="order-1 col-span-2 text-fg-secondary xl:order-none xl:col-span-1 xl:text-fg">
                    <span className="xl:hidden">{campaign.ownerUsername ? formatMessage(text.owner, { owner: campaign.ownerUsername }) : text.unknownOwner}</span>
                    <span className="hidden xl:inline">{campaign.ownerUsername ? `@${campaign.ownerUsername}` : labels.overview.unknown}</span>
                  </div>
                  <div role="cell" className="order-1 col-span-2 text-fg-secondary xl:order-none xl:col-span-1 xl:text-fg">
                    <span className="xl:hidden">{formatMessage(text.seatsQuota, { occupied: campaign.memberCount, max: seatLimit })}</span>
                    <span className="hidden xl:inline">{`${campaign.memberCount}/${seatLimit}`}</span>
                  </div>
                  <div role="cell" className="order-1 col-span-2 text-fg-secondary xl:order-none xl:col-span-1 xl:text-fg">
                    <span className="xl:hidden">{formatMessage(text.storageUsage, { size: storage })}</span>
                    <span className="hidden xl:inline">{formatMessage(text.storageShort, { size: storage })}</span>
                  </div>
                  <div role="cell" className={`order-1 col-span-2 xl:order-none xl:col-span-1 ${isNormal ? 'hidden xl:block' : ''}`}>
                    {isNormal && text.statusActive}
                    {campaign.isSuspended && <strong className="text-danger">{text.statusSuspended}</strong>}
                    {campaign.isSuspended && campaign.isArchived && ', '}
                    {campaign.isArchived && <strong className="text-gold">{text.statusArchived}</strong>}
                    {campaign.isSuspended && campaign.suspensionReason && <span className="block text-2xs text-fg-secondary">{formatMessage(text.reasonLabel, { reason: campaign.suspensionReason })}</span>}
                  </div>
                  <div role="cell" className="-mb-5 justify-self-end xl:mb-0">
                    <span className="xl:hidden">
                      <ActionMenu label={formatMessage(text.actionsFor, { title: campaign.title })} items={[action]} busy={list.busyId === campaign.id} />
                    </span>
                    <span className="hidden xl:block">
                      <Button
                        size="sm"
                        variant={action.tone === 'danger' ? 'danger' : 'ghost'}
                        aria-label={`${action.label}, ${campaign.title}`}
                        busy={list.busyId === campaign.id && campaign.isSuspended}
                        disabled={list.busyId !== null}
                        onClick={action.onSelect}
                      >
                        {action.label}
                      </Button>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {list.hidden && <p className="text-xs text-fg-secondary">{formatMessage(text.shown, { shown: whole.format(list.hidden.shown), total: whole.format(list.hidden.total) })}</p>}
      <p className="text-xs">{text.metadataOnly}</p>

      <AdminQuestion
        open={asked !== null}
        title={text.suspendConfirmTitle}
        label={text.confirmSuspendBtn}
        cancelLabel={labels.cancel}
        closeLabel={labels.close}
        busy={asked !== null && list.busyId === asked.id}
        onConfirm={() => asked && void suspend(asked)}
        onClose={() => setAsked(null)}
      >
        {asked && <p>{formatMessage(text.suspendConfirmText, { title: asked.title })}</p>}
        <TextField label={text.suspendReasonLabel} value={reason} onChange={setReason} rows={3} maxLength={REASON_MAX} hint={labels.usersSection.reasonHint} />
      </AdminQuestion>
    </div>
  );
}
