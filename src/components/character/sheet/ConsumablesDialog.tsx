/**
 * What the character can eat, drink or use up (redesign, stage 6), opened
 * with "Use" above the equipment or a press on the portrait: vessels to
 * drink from and fill, then the consumables, searchable.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import SearchField from '../../base/SearchField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import type { HeldItem } from '../../../lib/campaign/inventory';
import { cardKind } from '../../../lib/items/cards';
import { localDice } from '../../../lib/play/dice';
import { consumeOf, curesOf, healingOf, type WornItem } from '../../../lib/play/equipment';
import { entryImage } from '../../../lib/srd/entryImage';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure, formatUnits } from '../../../lib/ui/units';
import ItemSymbol from './ItemSymbol';
import { KIND_ICONS } from './itemIcons';
import type { ItemOf } from './PaperDoll';
import '../../../styles/sheet.css';

interface ConsumablesDialogProps {
  waters: { ref: string; label: string; pints: number; full: number }[];
  onDrinkWater: (ref: string) => void;
  onFillWater: (ref: string) => void;
  itemOf: ItemOf;
  items: (HeldItem & { ref: string })[];
  labelOf: (item: HeldItem) => string;
  canUse: boolean;
  doses: Record<string, number> | undefined;
  lang: string;
  dictionary: TranslationDictionary;
  onUse: (line: WornItem) => void;
  onClose: () => void;
}

export default function ConsumablesDialog({ waters, onDrinkWater, onFillWater, itemOf, items, labelOf, canUse, doses, lang, dictionary, onUse, onClose }: ConsumablesDialogProps) {
  const e = dictionary.characters.equipment;
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase(lang);
  const shown = items.filter((entry) => !needle || labelOf(entry).toLocaleLowerCase(lang).includes(needle));
  const picture = (ref: string) => (
    <span className="realm-item-picture">
      <ItemSymbol image={entryImage(itemOf(ref))} icon={KIND_ICONS[cardKind(ref, itemOf(ref)?.data)]} className="realm-item-picture__frame" />
    </span>
  );
  const name = (text: string) => <span className="block break-words font-serif text-lg leading-tight font-semibold text-heading">{text}</span>;
  return (
    <Dialog open onClose={onClose} title={e.consumablesTitle} description={canUse ? e.consumablesHint : e.consumablesOutside} closeLabel={dictionary.ui.close}>
      <div className="space-y-4">
        {waters.length > 0 && (
          <ul className="realm-surface realm-list-rule px-3 py-1">
            {waters.map((water) => (
              <li key={water.ref} className="flex flex-wrap items-center gap-x-3 py-1.5">
                {picture(water.ref)}
                <span className="min-w-32 flex-1 py-2">
                  {name(water.label)}
                  <span className="block text-2xs text-fg-muted">{formatMessage(e.liquidFill, { pints: formatUnits(water.pints, 'pint', lang), capacity: formatMeasure(water.full, 'pint', lang) })}</span>
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" disabled={water.pints >= water.full} aria-label={`${e.fillWater}: ${water.label}`} onClick={() => onFillWater(water.ref)}>
                    {e.fillWater}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={water.pints <= 0} aria-label={`${e.drinkPint}: ${water.label}`} onClick={() => onDrinkWater(water.ref)}>
                    {e.verbs.drink}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {items.length > 5 && <SearchField label={e.search} hideLabel value={query} onChange={setQuery} placeholder={e.search} clearLabel={dictionary.ui.clearSearch} />}
        {shown.length === 0 ? (
          <p className="py-4 text-center text-xs text-fg-muted">{items.length === 0 ? e.noConsumables : e.noMatches}</p>
        ) : (
          <ul className="realm-surface realm-list-rule px-3 py-1">
            {shown.map((entry) => {
              const item = itemOf(entry.ref);
              const healing = healingOf(item);
              const cures = curesOf(item);
              const verb = e.verbs[consumeOf(item)?.verb ?? 'apply'];
              return (
                <li key={`${entry.ref}|${entry.condition ?? ''}`} className="flex items-center gap-3 py-1.5">
                  {picture(entry.ref)}
                  <span className="min-w-0 flex-1 py-2">
                    {name(labelOf(entry))}
                    {healing && <span className="block text-xs text-fg">{formatMessage(e.heals, { dice: localDice(healing, dictionary.characters.rolls) })}</span>}
                    {cures.length > 0 && (
                      <span className="block text-xs text-fg">{formatMessage(e.cures, { conditions: new Intl.ListFormat(lang, { type: 'conjunction' }).format(cures.map((condition) => dictionary.vocabulary.conditions[condition])) })}</span>
                    )}
                    <span className="block text-2xs text-fg-muted">{doses?.[entry.ref] !== undefined ? formatMessage(e.dosesOpen, { count: doses[entry.ref] }) : formatMessage(e.pieces, { count: entry.quantity })}</span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!canUse}
                    aria-label={`${verb}: ${labelOf(entry)}`}
                    onClick={() => {
                      onUse({ ref: entry.ref, ...(entry.condition ? { condition: entry.condition } : {}) });
                      onClose();
                    }}
                  >
                    {verb}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
