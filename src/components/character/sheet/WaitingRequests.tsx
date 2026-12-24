/**
 * Requests for items that wait for a Dungeon Master, as cards before the
 * items of the inventory (plan 20261221_plan_next_stage/06_text_items.md,
 * phase 6). They count nowhere; the player may withdraw them.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/itemRequests';
import type { HeldItem, ItemChange } from '../../../lib/campaign/inventory';
import type { ItemRequest } from '../../../lib/campaign/itemRequests';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import '../../../styles/sheet.css';

interface WaitingRequestsProps {
  requests: readonly ItemRequest[];
  labelOf: (item: HeldItem | ItemChange) => string;
  onWithdraw: (distributionId: string) => Promise<void>;
  dictionary: TranslationDictionary;
}

/** List items for the grid of the item cards */
export default function WaitingRequests({ requests, labelOf, onWithdraw, dictionary }: WaitingRequestsProps) {
  const t = dictionary.itemRequests;
  const [working, setWorking] = useState<string | null>(null);
  const withdraw = async (id: string) => {
    setWorking(id);
    try {
      await onWithdraw(id);
      showToast(t.withdrawn);
    } catch (err) {
      console.error('[inventory] Withdrawing a request failed:', err);
      showToast(t.withdrawFailed, 'danger');
    } finally {
      setWorking(null);
    }
  };
  return requests.map((request) => (
    <li key={request.id} className="realm-item-card" data-rarity="mundane">
      <div className="flex items-start gap-2">
        <span className="realm-item-card__icon" aria-hidden="true">
          <Icon name="hourglass" />
        </span>
        <p className="min-w-0 flex-1 break-words text-sm font-semibold text-fg">
          {request.wish.quantity > 1 && <span className="mr-1.5 font-mono text-fg-muted">{request.wish.quantity}×</span>}
          {labelOf(request.wish)}
        </p>
      </div>
      <p className="text-2xs text-fg-muted">{t.pending}</p>
      {request.from && <p className="break-words text-2xs text-fg-muted">{formatMessage(t.pendingFrom, { item: labelOf(request.from) })}</p>}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
        <Tag variant="warning">{t.asked}</Tag>
        <Button variant="ghost" size="sm" icon="close" disabled={working !== null} onClick={() => void withdraw(request.distributionId)}>
          {t.withdraw}
        </Button>
      </div>
    </li>
  ));
}
