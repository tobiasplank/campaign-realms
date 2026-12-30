/**
 * Shots from the sheet: each one takes a piece of ammunition from the
 * inventory and can be taken back. The count goes down at once; until the
 * inventory shows it, the shots under way are counted on top of it.
 */
import { useRef, useState } from 'react';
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

interface Shot {
  ref: string;
  /** The inventory there was when it was stored; null while it is on its way */
  storedWith: { changes: InventoryLedgerView['changes'] | undefined } | null;
}

export function useShots(carried: readonly InventoryEntry[], ledger: Pick<InventoryLedgerView, 'use' | 'undo' | 'changes'> | null, play: TranslationDictionary['characters']['play']): Shots {
  const changes = ledger?.changes;
  const newest = useRef(changes);
  newest.current = changes;
  /** Shots the inventory doesn't show yet: those on their way, and stored ones until a newer inventory is there, which counts by itself, also after an undo */
  const [fired, setFired] = useState<readonly Shot[]>([]);
  const underWay = (ref: string) => fired.filter((shot) => shot.ref === ref && (shot.storedWith === null || shot.storedWith.changes === changes)).length;
  const left = (ref: string) => Math.max(0, ammoCount(carried, ref) - underWay(ref));

  const fire = (ammo: Ammo) => {
    const line = shotLine(carried, ammo.ref, underWay(ammo.ref));
    // Outside a campaign the inventory is part of the sheet and nothing at the table changes it
    if (!ledger || !line) return;
    const rest = left(ammo.ref) - 1;
    const words = wordsFor(play.ammo, ammo.slug);
    const message = formatMessage(rest > 0 ? words.used : words.usedLast, { ammo: ammo.name, count: rest });
    const shot: Shot = { ref: ammo.ref, storedWith: null };
    setFired((now) => [...now.filter(({ storedWith }) => storedWith === null || storedWith.changes === changes), shot]);
    ledger.use([{ ref: ammo.ref, quantity: 1, ...(line.condition ? { condition: line.condition } : {}) }]).then(
      (id) => {
        setFired((now) => now.map((other) => (other === shot ? { ...shot, storedWith: { changes: newest.current } } : other)));
        if (id) showUndoToast(message, () => ledger.undo(id));
        else showToast(message);
      },
      (err: unknown) => {
        console.error('[inventory] Taking ammunition failed:', err);
        setFired((now) => now.filter((other) => other !== shot));
        showToast(play.ammoFailed, 'danger');
      },
    );
  };
  return { left, fire };
}
