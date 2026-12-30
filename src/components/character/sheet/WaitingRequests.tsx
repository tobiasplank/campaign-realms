/**
 * Requests for items that wait for a Dungeon Master, as rows before the
 * items of the inventory (plan 20261221_plan_next_stage/06_text_items.md,
 * phase 6). They count nowhere; the player may withdraw them.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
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

/** List items for the rows of the items */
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
    <li key={request.id} className="flex flex-wrap items-center gap-x-3.5 py-1.5">
      <span className="realm-item-picture" data-empty>
        <span className="realm-item-picture__frame" aria-hidden="true">
          <Icon name="hourglass" />
        </span>
      </span>
      <span className="min-w-40 flex-1">
        <span className="block break-words font-serif text-lg leading-tight font-semibold text-heading">{labelOf(request.wish)}</span>
        <span className="block text-xs text-warning">{t.pending}</span>
        {(request.wish.quantity > 1 || request.from) && (
          <span className="block break-words text-2xs text-fg-muted">
            {[...(request.wish.quantity > 1 ? [formatMessage(dictionary.characters.equipment.pieces, { count: request.wish.quantity })] : []), ...(request.from ? [formatMessage(t.pendingFrom, { item: labelOf(request.from) })] : [])].join(', ')}
          </span>
        )}
      </span>
      <Button variant="ghost" size="sm" disabled={working !== null} onClick={() => void withdraw(request.distributionId)}>
        {t.withdraw}
      </Button>
    </li>
  ));
}
