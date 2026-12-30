/**
 * What fits a slot of the worn equipment, to pick from (redesign, stage 6):
 * a searchable list with what is worn there, how a versatile weapon is held
 * and the fuel left in a lamp. Loaded with the first slot someone opens.
 */
import { useMemo, useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import NumberStepper from '../../base/NumberStepper';
import SearchField from '../../base/SearchField';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/trades';
import type { HeldItem } from '../../../lib/campaign/inventory';
import { cardKind } from '../../../lib/items/cards';
import { itemUse } from '../../../lib/items/use';
import { EQUIPMENT_SLOTS, fitsSlot, handednessOf, type EquipmentSlot, type Equipped, type WornItem } from '../../../lib/play/equipment';
import { entryImage } from '../../../lib/srd/entryImage';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import ItemSymbol from './ItemSymbol';
import { KIND_ICONS } from './itemIcons';
import type { ItemOf } from './PaperDoll';
import '../../../styles/sheet.css';

const lineOf = (item: HeldItem): WornItem | null => ('ref' in item ? { ref: item.ref, ...(item.condition ? { condition: item.condition } : {}) } : null);
const sameLine = (a: WornItem, b: WornItem) => a.ref === b.ref && (a.condition ?? null) === (b.condition ?? null);

export default function SlotDialog({
  slot,
  equipped,
  items,
  itemOf,
  labelOf,
  dictionary,
  onPut,
  onTakeOff,
  onGrip,
  onFuel,
  onClose,
  blocked,
  lock,
}: {
  slot: EquipmentSlot;
  equipped: Equipped;
  items: readonly HeldItem[];
  itemOf: ItemOf;
  labelOf: (item: WornItem) => string;
  dictionary: TranslationDictionary;
  onPut: (line: WornItem) => void;
  onTakeOff: () => void;
  onGrip: (grip: 'one' | 'two') => void;
  onFuel: (hours: number) => void;
  onClose: () => void;
  blocked?: (line: WornItem) => boolean;
  lock?: (line: WornItem) => string | null;
}) {
  const t = dictionary.characters.equipment;
  const [query, setQuery] = useState('');
  const current = equipped[slot] ?? null;
  const candidates = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return items
      .flatMap((item) => {
        const line = lineOf(item);
        return line && fitsSlot(itemOf(line.ref), slot) && !blocked?.(line) ? [{ line, quantity: item.quantity }] : [];
      })
      .filter(({ line }) => !needle || labelOf(line).toLocaleLowerCase().includes(needle))
      .sort((a, b) => compareLabels(labelOf(a.line), labelOf(b.line)));
  }, [items, itemOf, labelOf, query, slot, blocked]);
  const versatileInHand = slot === 'mainHand' && current && handednessOf(itemOf(current.ref)) === 'versatile';
  const light = current ? itemUse(itemOf(current.ref)).light : undefined;

  return (
    <Dialog
      open
      onClose={onClose}
      title={formatMessage(t.choose, { slot: t.slots[slot] })}
      closeLabel={dictionary.ui.close}
      footer={
        current ? (
          <Button
            variant="ghost"
            size="sm"
            icon="close"
            onClick={() => {
              onTakeOff();
              onClose();
            }}
          >
            {t.takeOff}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        {versatileInHand && (
          <SegmentedControl
            label={t.grip}
            value={current.grip === 'two' ? 'two' : 'one'}
            onChange={onGrip}
            options={[
              { value: 'one', label: dictionary.characters.play.oneHand },
              { value: 'two', label: dictionary.characters.play.twoHands },
            ]}
          />
        )}
        {current && light?.fuel && (
          <div className="realm-surface flex flex-wrap items-center justify-between gap-3 px-4 py-2">
            <span className="min-w-0">
              <span className="block text-sm text-fg">{t.fuelHours}</span>
              <span className="block text-2xs text-fg-muted">{formatMessage(t.fuelHint, { fuel: labelOf({ ref: light.fuel }), hours: light.hours })}</span>
            </span>
            <NumberStepper
              label={t.fuelHours}
              value={current.fuel ?? 0}
              min={0}
              max={light.hours}
              onChange={onFuel}
              decreaseLabel={t.fuelLess}
              increaseLabel={t.fuelMore}
              format={(hours) => formatMessage(t.fuel, { hours })}
            />
          </div>
        )}
        <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.search} clearLabel={dictionary.ui.clearSearch} />
        {candidates.length === 0 ? (
          <p className="py-4 text-center text-xs text-fg-muted">{query ? t.noMatches : t.nothingFits}</p>
        ) : (
          <ul className="realm-surface realm-list-rule px-3 py-1">
            {candidates.map(({ line, quantity }) => {
              const selected = !!current && sameLine(current, line);
              // What is worn already may move here from its slot
              const moves = EQUIPMENT_SLOTS.filter((other) => equipped[other] && sameLine(equipped[other], line)).length >= quantity;
              const reason = moves ? null : (lock?.(line) ?? null);
              return (
                <li key={`${line.ref}|${line.condition ?? ''}`}>
                  <button
                    type="button"
                    className="realm-sheet-hand disabled:cursor-not-allowed disabled:opacity-60"
                    aria-pressed={selected}
                    disabled={reason !== null}
                    onClick={() => {
                      onPut(line);
                      onClose();
                    }}
                  >
                    <span className="realm-item-picture">
                      <ItemSymbol image={entryImage(itemOf(line.ref))} icon={KIND_ICONS[cardKind(line.ref, itemOf(line.ref)?.data)]} className="realm-item-picture__frame" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 font-serif text-lg leading-tight font-semibold text-heading">
                        {labelOf(line)}
                        {selected && <Icon name="check" className="text-accent" />}
                      </span>
                      <span className="block text-2xs text-fg-muted">{formatMessage(dictionary.trades.held, { count: quantity })}</span>
                      {reason && <span className="block text-2xs text-fg-secondary">{reason}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
