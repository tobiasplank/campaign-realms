/**
 * "Only for" in an item's details on the sheet (house rule): why the
 * character can't equip it, that it stays on when it is worn already, and
 * for Dungeon Master roles the exception.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/wearers';
import { withNamedWearer } from '../../../lib/items/wearerView';
import type { ItemLike } from '../../../lib/play/equipment';
import { showToast } from '../../../lib/ui/toast';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { InventoryLedgerView } from '../useInventoryLedger';
import { useWearerCheck } from '../wearer';

export default function WearerNotice({ id, itemRef, item, worn, ledger, dictionary }: { id: string; itemRef: string; item: ItemLike; worn: boolean; ledger: InventoryLedgerView | null; dictionary: TranslationDictionary }) {
  const t = dictionary.wearers.sheet;
  const { lock, excepted } = useWearerCheck(dictionary);
  const [saving, setSaving] = useState(false);
  const busy = useDelayedFlag(saving);
  const reason = lock(item);
  const exception = excepted(item);
  if (!reason && !exception) return null;
  const change = async (on: boolean) => {
    if (!ledger?.allowWearer) return;
    setSaving(true);
    try {
      await ledger.allowWearer(itemRef, on);
      showToast(on ? t.allowDone : t.revokeDone);
    } catch (err) {
      console.error('[inventory] Saving who may equip an item failed:', err);
      showToast(t.failed, 'danger');
    } finally {
      setSaving(false);
    }
  };
  // The last named character of an item made for certain characters only stays: with nobody left it would fit everyone
  const canChange = ledger?.allowWearer && (!exception || (item?.data.wearers && withNamedWearer(item.data.wearers, ledger.characterId, false)));
  return (
    <div id={id} className="space-y-2 rounded-lg border border-line-subtle bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-fg">{reason ?? t.allowed}</p>
        <Tag>{dictionary.ui.houseRule}</Tag>
      </div>
      {reason && <p className="text-xs text-fg-secondary">{worn ? t.worn : t.locked}</p>}
      {canChange && (
        <Button variant="secondary" size="sm" busy={busy} disabled={saving} onClick={() => void change(!exception)}>
          {exception ? t.revoke : t.allow}
        </Button>
      )}
    </div>
  );
}
