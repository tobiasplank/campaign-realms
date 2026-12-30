/**
 * Paper doll of the inventory tab (phase F2, A1): a large portrait in the
 * middle with five sockets on each side and the hands below it. A filled
 * socket shows the item large with the rarity on its edge, the slot as a
 * small icon and a diamond when attuned.
 *
 *   head        |            | amulet
 *   cloak       |            | belt
 *   chest       |  portrait  | ring
 *   gloves      |            | ring
 *   boots       |            | bracers
 *               | main  off  |
 *
 * While an item is dragged, the slots it fits light up (and the portrait
 * for consumables); the others fade. Clicking a slot opens a searchable
 * list of the items that fit it; clicking the portrait opens the
 * consumables to use. Hovering the portrait covers it with a dark veil:
 * slowly flowing lava lamp blobs in a few random colors picked from the
 * portrait (the theme's veil colors without a picture).
 */
import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { imageColors, rgbText } from '../../../lib/ui/palette';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon, { type IconName } from '../../base/Icon';
import ItemSymbol from './ItemSymbol';
import { entryImage } from '../../../lib/srd/entryImage';
import SearchField from '../../base/SearchField';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import '../../../i18n/parts/trades';
import type { HeldItem } from '../../../lib/campaign/inventory';
import { bothHands, canRefuel, EQUIPMENT_SLOTS, equip, fitsSlot, handednessOf, isConsumable, parseDraggedLine, setFuel, setGrip, unequip, type EquipmentSlot, type Equipped, type WornItem } from '../../../lib/play/equipment';
import { itemUse } from '../../../lib/items/use';
import NumberStepper from '../../base/NumberStepper';
import type { ItemData } from '../../../lib/srd/schema';
import { formatMessage } from '../../../lib/ui/format';
import { compareLabels } from '../../../lib/ui/collate';
import { cardKind, cardRarity } from '../../../lib/items/cards';
import { KIND_ICONS } from './itemIcons';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

/** Data type of a dragged inventory line */
export const DRAG_TYPE = 'application/x-realm-item';

const SLOT_ICONS: Record<EquipmentSlot, IconName> = {
  head: 'slot-head',
  cloak: 'slot-cloak',
  neck: 'gem',
  chest: 'slot-chest',
  hands: 'slot-gloves',
  belt: 'slot-belt',
  ringLeft: 'slot-ring',
  ringRight: 'slot-ring',
  wrists: 'slot-bracers',
  mainHand: 'slot-weapon',
  offHand: 'shield',
  feet: 'footprints',
};

const LEFT: EquipmentSlot[] = ['head', 'cloak', 'chest', 'hands', 'feet'];
const RIGHT: EquipmentSlot[] = ['neck', 'belt', 'ringLeft', 'ringRight', 'wrists'];
/** Below the portrait */
const HANDS: EquipmentSlot[] = ['mainHand', 'offHand'];

type ItemOf = (ref: string) => { data: ItemData; image?: unknown } | null | undefined;

interface PaperDollProps {
  equipped: Equipped;
  onChange: (next: Equipped) => void;
  /** Carried lines, to pick from and to count */
  items: readonly HeldItem[];
  itemOf: ItemOf;
  labelOf: (item: WornItem) => string;
  portrait: ReactNode;
  dictionary: TranslationDictionary;
  /** The line being dragged from the item cards; lights up where it fits */
  dragging: WornItem | null;
  onDragEnd: () => void;
  /** Opens the consumables (click on the portrait) or uses one dropped there */
  onPortrait: (dropped: WornItem | null) => void;
  /** Fuel (Oil) dropped on the lamp or lantern in a slot */
  onRefuel: (slot: EquipmentSlot, fuel: WornItem) => void;
  /** Shown right of the slots (Armor Class, Attunement, carried weight) */
  aside?: ReactNode;
  /** Items the character is attuned to: their sockets show a diamond */
  attunedRefs?: readonly string[];
  /** A filled slot was clicked: show the item's details (with "Change" and "Take off") */
  onDetails: (slot: EquipmentSlot, item: WornItem) => void;
  /** The slot whose chooser is open (controlled, so the details can open it) */
  choosing: EquipmentSlot | null;
  onChoose: (slot: EquipmentSlot | null) => void;
  /** Drag starts from a filled slot */
  onDragStart: (line: WornItem & { fromSlot: EquipmentSlot }) => void;
  /** Lines that can't be worn or held (a broken condition stage) */
  blocked?: (line: WornItem) => boolean;
  /** Why the character can't put it on ("Only for"); null when it can. What is worn may still move to another slot */
  lock?: (line: WornItem) => string | null;
}

export const lineOf = (item: HeldItem): WornItem | null => ('ref' in item ? { ref: item.ref, ...(item.condition ? { condition: item.condition } : {}) } : null);
const sameLine = (a: WornItem, b: WornItem) => a.ref === b.ref && (a.condition ?? null) === (b.condition ?? null);

export default function PaperDoll({ equipped, onChange, items, itemOf, labelOf, portrait, dictionary, dragging, onDragEnd, onPortrait, onRefuel, aside, attunedRefs, onDetails, choosing, onChoose, onDragStart, blocked, lock }: PaperDollProps) {
  const t = dictionary.characters.equipment;
  const [over, setOver] = useState<EquipmentSlot | 'portrait' | null>(null);
  const setChoosing = onChoose;
  const auraRef = useRef<HTMLSpanElement>(null);
  const wakeAura = (portraitEl: HTMLElement) => {
    const aura = auraRef.current;
    const image = portraitEl.querySelector('img');
    if (!aura) return;
    const colors = image ? imageColors(image, 5) : [];
    for (let index = 0; index < 5; index++) {
      const color = colors.length > 0 ? colors[index % colors.length] : null;
      if (color) aura.style.setProperty(`--aura-${index + 1}`, rgbText(color));
      else aura.style.removeProperty(`--aura-${index + 1}`);
    }
  };
  const heldOf = (worn: WornItem) => items.find((item) => 'ref' in item && item.ref === worn.ref && (item.condition ?? null) === (worn.condition ?? null))?.quantity ?? 0;
  const put = (slot: EquipmentSlot, worn: WornItem) => onChange(equip(equipped, slot, worn, heldOf(worn), itemOf));
  // Both hands on one weapon: the off hand shows it too
  const twoHanded = bothHands(equipped, itemOf) ? equipped.mainHand : null;

  const readDrop = (event: DragEvent): (WornItem & { fromSlot?: EquipmentSlot }) | null => {
    try {
      const value: unknown = JSON.parse(event.dataTransfer.getData(DRAG_TYPE));
      return parseDraggedLine(value);
    } catch {
      return null;
    }
  };
  const target = (key: EquipmentSlot | 'portrait', fits: boolean, onDrop: (worn: WornItem & { fromSlot?: EquipmentSlot }) => void) => ({
    onDragOver: (event: DragEvent) => {
      if (!fits) return;
      event.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver((current) => (current === key ? null : current)),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setOver(null);
      const worn = readDrop(event);
      onDragEnd();
      if (worn) onDrop(worn);
    },
  });

  const locked = (line: WornItem & { fromSlot?: EquipmentSlot }) => !line.fromSlot && !!lock?.(line);

  const slotView = (slot: EquipmentSlot) => {
    const linked = slot === 'offHand' && !equipped.offHand && !!twoHanded;
    const worn = equipped[slot] ?? (linked ? twoHanded : null);
    const refuels = !!dragging && canRefuel(equipped, slot, itemOf(dragging.ref), itemOf);
    const fromHere = (dragging as { fromSlot?: EquipmentSlot } | null)?.fromSlot === slot;
    const fits = !!dragging && !fromHere && ((fitsSlot(itemOf(dragging.ref), slot) && !blocked?.(dragging) && !locked(dragging)) || refuels);
    const light = worn ? itemUse(itemOf(worn.ref)).light : undefined;
    const data = worn ? itemOf(worn.ref)?.data : undefined;
    const kind = worn ? cardKind(worn.ref, data) : null;
    return (
      <div key={slot} className="realm-socket">
      <span className="realm-socket__label" aria-hidden="true">{t.slots[slot]}</span>
      <button
        type="button"
        className="realm-doll-slot realm-socket__frame"
        data-rarity={worn ? cardRarity(data) : undefined}
        data-filled={worn ? true : undefined}
        data-linked={linked || undefined}
        data-fits={dragging && !fromHere ? (fits ? 'yes' : 'no') : undefined}
        data-over={over === slot || undefined}
        aria-haspopup="dialog"
        title={worn ? formatMessage(t.slotDetails, { item: labelOf(worn) }) : undefined}
        onClick={() => (worn ? onDetails(linked ? 'mainHand' : slot, worn) : setChoosing(slot))}
        draggable={worn ? true : undefined}
        onDragStart={
          worn
            ? (event) => {
                const from = linked ? 'mainHand' : slot;
                const dragged = { ref: worn.ref, ...(worn.condition ? { condition: worn.condition } : {}), fromSlot: from };
                event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragged));
                event.dataTransfer.effectAllowed = 'move';
                onDragStart(dragged);
              }
            : undefined
        }
        onDragEnd={worn ? onDragEnd : undefined}
        {...target(slot, fits, (line) => {
          if (canRefuel(equipped, slot, itemOf(line.ref), itemOf)) onRefuel(slot, line);
          else if (fitsSlot(itemOf(line.ref), slot) && !blocked?.(line) && !locked(line)) {
            // Moved from another slot: it leaves that one
            const base = line.fromSlot && line.fromSlot !== slot ? unequip(equipped, line.fromSlot) : equipped;
            const { fromSlot: _from, ...plain } = line;
            onChange(equip(base, slot, { ...plain, ...(line.fromSlot ? { fuel: equipped[line.fromSlot]?.fuel } : {}) }, heldOf(plain), itemOf));
          }
        })}
      >
        <ItemSymbol image={worn && entryImage(itemOf(worn.ref))} icon={kind ? KIND_ICONS[kind] : SLOT_ICONS[slot]} className="realm-socket__symbol" iconClassName="realm-socket__icon" />
        {worn && (
          <span className="realm-socket__slot-icon" aria-hidden="true">
            <Icon name={SLOT_ICONS[slot]} />
          </span>
        )}
        {worn && attunedRefs?.includes(worn.ref) && <span className="realm-socket__attuned" title={t.attunement.attuned} />}
        <span className="sr-only">
          {t.slots[slot]}: {worn ? labelOf(worn) : t.empty}
        </span>
      </button>
      {worn && <span className="realm-socket__name">{labelOf(worn)}</span>}
      {linked && <span className="realm-socket__note">{dictionary.characters.play.inBothHands}</span>}
      {!linked && light?.fuel && (
        <span className={`realm-socket__note ${worn?.fuel ? '' : 'text-warning'}`}>
          {worn?.fuel ? formatMessage(t.fuel, { hours: worn.fuel }) : formatMessage(t.noFuel, { fuel: labelOf({ ref: light.fuel }) })}
        </span>
      )}
      </div>
    );
  };
  const consumableFits = !!dragging && isConsumable(itemOf(dragging.ref));

  return (
    <section aria-label={t.heading} className="realm-doll">
      <div className="realm-doll__side realm-doll__side--left">{LEFT.map(slotView)}</div>
      <div className="realm-doll__center">
      <button
        type="button"
        className="realm-doll__portrait"
        data-fits={dragging ? (consumableFits ? 'yes' : 'no') : undefined}
        data-over={over === 'portrait' || undefined}
        aria-label={t.useConsumable}
        title={t.useConsumable}
        aria-haspopup="dialog"
        onClick={() => onPortrait(null)}
        onMouseEnter={(event) => wakeAura(event.currentTarget)}
        onFocus={(event) => wakeAura(event.currentTarget)}
        {...target('portrait', consumableFits, (line) => isConsumable(itemOf(line.ref)) && onPortrait(line))}
      >
        {portrait}
        <span ref={auraRef} className="realm-doll-aura" aria-hidden="true" />
        <span className="realm-doll__portrait-hint" aria-hidden="true">
          <Icon name="flask" />
          {t.useConsumable}
        </span>
      </button>
      <div className="realm-doll__hands">{HANDS.map(slotView)}</div>
      </div>
      <div className="realm-doll__side realm-doll__side--right">{RIGHT.map(slotView)}</div>
      {aside && <div className="realm-doll__aside">{aside}</div>}
      {choosing && (
        <SlotDialog
          slot={choosing}
          equipped={equipped}
          items={items}
          itemOf={itemOf}
          labelOf={labelOf}
          dictionary={dictionary}
          onPut={(line) => put(choosing, line)}
          onTakeOff={() => onChange(unequip(equipped, choosing))}
          onGrip={(grip) => onChange(setGrip(equipped, grip))}
          onFuel={(hours) => onChange(setFuel(equipped, choosing, hours))}
          onClose={() => setChoosing(null)}
          blocked={blocked}
          lock={lock}
        />
      )}
    </section>
  );
}

function SlotDialog({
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
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2">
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
          <ul className="space-y-1.5">
            {candidates.map(({ line, quantity }) => {
              const selected = !!current && sameLine(current, line);
              // What is worn already may move here from its slot
              const moves = EQUIPMENT_SLOTS.filter((other) => equipped[other] && sameLine(equipped[other], line)).length >= quantity;
              const reason = moves ? null : (lock?.(line) ?? null);
              return (
                <li key={`${line.ref}|${line.condition ?? ''}`}>
                  <button
                    type="button"
                    className="realm-trade-row"
                    aria-pressed={selected}
                    disabled={reason !== null}
                    onClick={() => {
                      onPut(line);
                      onClose();
                    }}
                  >
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-sm text-fg">{labelOf(line)}</span>
                      <span className="block text-2xs text-fg-muted">{formatMessage(dictionary.trades.held, { count: quantity })}</span>
                      {reason && <span className="block text-2xs text-fg-secondary">{reason}</span>}
                    </span>
                    {selected && <Icon name="check" className="text-accent" />}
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
