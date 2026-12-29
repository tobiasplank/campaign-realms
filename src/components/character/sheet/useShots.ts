/**
 * Shots from the sheet: each one takes a piece of ammunition from the
 * inventory and can be taken back. The count goes down at once; until the
 * inventory shows it, the shots under way are counted on top of it.
 */
import { useCallback, useState } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import type { InventoryEntry } from '../../../lib/rules/srd521/types';
import { ammoCount, ammoLevel, shotLine } from '../../../lib/play/ammunition';
import { formatMessage } from '../../../lib/ui/format';
import { showToast, showUndoToast } from '../../../lib/ui/toast';
import type { InventoryLedgerView } from '../useInventoryLedger';

type AmmoTexts = TranslationDictionary['characters']['play']['ammo'];

export interface Ammo {
  /** What the weapon's `ammunition` names */
  slug: string;
  ref: string;
  /** Name of the item, for ammunition of the campaign's own */
  name: string;
}

export function wordsFor(texts: AmmoTexts, slug: string): AmmoTexts['other'] {
  if (slug === 'arrows' || slug === 'bolts' || slug === 'needles') return texts[slug];
  return slug === 'firearm-bullets' || slug === 'sling-bullets' ? texts.bullets : texts.other;
}

/** How much is left, as the weapon's card says it */
export function ammoText(texts: AmmoTexts, { slug, name }: Ammo, count: number): string {
  const words = wordsFor(texts, slug);
  const level = ammoLevel(count);
  const template = level === 'none' ? words.none : level === 'low' ? (count === 1 ? words.last : words.low) : words.many;
  return formatMessage(template, { ammo: name, count });
}

interface Shots {
  left: (ref: string) => number;
  fire: (ammo: Ammo) => void;
}

export function useShots(carried: readonly InventoryEntry[], ledger: Pick<InventoryLedgerView, 'use' | 'undo' | 'changes'> | null, play: TranslationDictionary['characters']['play']): Shots {
  const changes = ledger?.changes;
  /** Shots the inventory doesn't show yet, and the inventory they were fired with: a newer one counts by itself, also after an undo */
  const [fired, setFired] = useState<Record<string, { changes: typeof changes; shots: number }>>({});
  const underWay = (ref: string) => (fired[ref]?.changes === changes ? (fired[ref]?.shots ?? 0) : 0);
  const left = (ref: string) => Math.max(0, ammoCount(carried, ref) - underWay(ref));
  const count = useCallback(
    (ref: string, by: 1 | -1) =>
      setFired((now) => {
        const known = now[ref]?.changes === changes ? now[ref].shots : 0;
        return { ...now, [ref]: { changes, shots: Math.max(0, known + by) } };
      }),
    [changes],
  );

  const fire = (ammo: Ammo) => {
    const line = shotLine(carried, ammo.ref, underWay(ammo.ref));
    // Outside a campaign the inventory is part of the sheet and nothing at the table changes it
    if (!ledger || !line) return;
    const rest = left(ammo.ref) - 1;
    const words = wordsFor(play.ammo, ammo.slug);
    const message = formatMessage(rest > 0 ? words.used : words.usedLast, { ammo: ammo.name, count: rest });
    count(ammo.ref, 1);
    ledger.use([{ ref: ammo.ref, quantity: 1, ...(line.condition ? { condition: line.condition } : {}) }]).then(
      (id) => (id ? showUndoToast(message, () => ledger.undo(id)) : showToast(message)),
      (err: unknown) => {
        console.error('[inventory] Taking ammunition failed:', err);
        count(ammo.ref, -1);
        showToast(play.ammoFailed, 'danger');
      },
    );
  };
  return { left, fire };
}
