/**
 * After a fight: what the character shot, with the half a search of a minute
 * finds again (SRD, Ammunition). The player picks it up or leaves it; what
 * they left is remembered in the browser until they shoot again.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/ammunition';
import { spentAmmo } from '../../../lib/play/ammunition';
import { formatMessage } from '../../../lib/ui/format';
import { showToast, showUndoToast } from '../../../lib/ui/toast';
import type { InventoryLedgerView } from '../useInventoryLedger';
import { useClosedNotices } from './useClosedNotices';
import { wordsFor, type Ammo } from './useShots';
import '../../../styles/play.css';

interface SpentAmmoProps {
  /** The ammunition of the character's weapons, each once */
  ammo: readonly Ammo[];
  ledger: Pick<InventoryLedgerView, 'changes' | 'undo'> & { recover: NonNullable<InventoryLedgerView['recover']> };
  texts: TranslationDictionary['ammunition'];
  /** Stage of pieces picked up, with item conditions on */
  conditionOf: (ref: string) => string | undefined;
}

export default function SpentAmmo({ ammo, ledger, texts, conditionOf }: SpentAmmoProps) {
  const { closed, close } = useClosedNotices();
  const [busy, setBusy] = useState(false);
  if (closed === null) return null;
  const spent = ammo.flatMap((entry) => {
    const found = spentAmmo(ledger.changes, entry.ref, Date.now(), closed);
    return found ? [{ ...entry, ...found }] : [];
  });
  if (spent.length === 0) return null;

  const collect = async ({ slug, name, ref, found }: (typeof spent)[number]) => {
    const words = wordsFor(texts.ammo, slug);
    const condition = conditionOf(ref);
    setBusy(true);
    try {
      const id = await ledger.recover([{ ref, quantity: found, ...(condition ? { condition } : {}) }]);
      const message = formatMessage(found === 1 ? words.collectedOne : words.collected, { ammo: name, count: found });
      if (id) showUndoToast(message, () => ledger.undo(id));
      else showToast(message);
    } catch (err) {
      console.error('[inventory] Picking up ammunition failed:', err);
      showToast(texts.ammoCollectFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ul className="mb-3 space-y-2">
      {spent.map((entry) => {
        const words = wordsFor(texts.ammo, entry.slug);
        return (
          <li key={entry.ref} className="realm-surface flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-sm font-semibold text-fg">{formatMessage(words.shot, { ammo: entry.name, count: entry.shots })}</p>
              <p className="text-2xs text-fg-muted">{texts.ammoHalf}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void collect(entry)}>
                {formatMessage(entry.found === 1 ? words.collectOne : words.collect, { count: entry.found })}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => close([entry.last])}>
                {texts.ammoLeave}
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
