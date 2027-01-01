/**
 * Worn equipment of the inventory tab (redesign, stage 6): ten slots for the
 * body and what is held below them, with the three attunements beside it.
 * Where there is room the slots stand in two rows; on phones they frame the
 * portrait, which is out of sight there while the tab scrolls.
 *
 *   phone:  head    portrait  amulet     wide:  head   cloak chest gloves boots
 *           cloak             ring              amulet belt  ring  ring   bracers
 *           chest             ring
 *           gloves bracers belt boots
 *
 * While an item is dragged, the places it fits light up (the portrait for
 * consumables); the others fade. An empty slot opens a searchable list of
 * what fits it, a filled one the item's window.
 */
import { useState, type DragEvent, type ReactNode } from 'react';
import type { IconName } from '../../base/Icon';
import { later } from '../../base/Later';
import ItemSymbol from './ItemSymbol';
import type { ItemCard } from './ItemCards';
import WearStroke from './WearStroke';
import { entryImage } from '../../../lib/srd/entryImage';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import type { HeldItem } from '../../../lib/campaign/inventory';
import { bothHands, canRefuel, equip, fitsSlot, setFuel, setGrip, unequip, type EquipmentSlot, type Equipped, type WornItem } from '../../../lib/play/equipment';
import { ATTUNEMENT_MAX } from '../../../lib/play/state';
import { itemUse } from '../../../lib/items/use';
import type { ItemData } from '../../../lib/srd/schema';
import { formatMessage } from '../../../lib/ui/format';
import { cardKind } from '../../../lib/items/cards';
import { DRAG_TYPE, readDragged } from '../../play/itemDrag';
import { KIND_ICONS } from './itemIcons';
import '../../../styles/sheet.css';

const SlotDialog = later(() => import('./SlotDialog'));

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

/** In reading order of the two rows */
const BODY: EquipmentSlot[] = ['head', 'cloak', 'chest', 'hands', 'feet', 'neck', 'belt', 'ringLeft', 'ringRight', 'wrists'];

export type ItemOf = (ref: string) => { data: ItemData; image?: unknown } | null | undefined;

interface PaperDollProps {
  equipped: Equipped;
  onChange: (next: Equipped) => void;
  /** Carried lines, to pick from and to count */
  items: readonly HeldItem[];
  itemOf: ItemOf;
  labelOf: (item: WornItem) => string;
  /** Condition of a line, as a stroke under its picture */
  levelOf: (line: WornItem) => ItemCard['level'];
  portrait: ReactNode;
  dictionary: TranslationDictionary;
  /** The line being dragged from the item rows; lights up where it fits */
  dragging: WornItem | null;
  onDragEnd: () => void;
  /** Opens the consumables (click on the portrait) or uses one dropped there */
  onPortrait: (dropped: WornItem | null) => void;
  /** What the portrait takes */
  canUse: (ref: string) => boolean;
  /** Fuel (Oil) dropped on the lamp or lantern in a slot */
  onRefuel: (slot: EquipmentSlot, fuel: WornItem) => void;
  /** Items the character is attuned to: their slots show a dot */
  attunedRefs: readonly string[];
  /** A filled slot was clicked: show the item's window (with "Change" and "Take off") */
  onDetails: (slot: EquipmentSlot, item: WornItem) => void;
  /** The slot whose chooser is open (controlled, so the window can open it) */
  choosing: EquipmentSlot | null;
  onChoose: (slot: EquipmentSlot | null) => void;
  /** Drag starts from a filled slot */
  onDragStart: (line: WornItem & { fromSlot: EquipmentSlot }) => void;
  /** Lines that can't be worn or held (a broken condition stage) */
  blocked?: (line: WornItem) => boolean;
  /** Why the character can't put it on ("Only for"); null when it can. What is worn may still move to another slot */
  lock?: (line: WornItem) => string | null;
}

export default function PaperDoll({ equipped, onChange, items, itemOf, labelOf, levelOf, portrait, dictionary, dragging, onDragEnd, onPortrait, canUse, onRefuel, attunedRefs, onDetails, choosing, onChoose, onDragStart, blocked, lock }: PaperDollProps) {
  const t = dictionary.characters.equipment;
  const [over, setOver] = useState<EquipmentSlot | 'portrait' | null>(null);
  const heldOf = (worn: WornItem) => items.find((item) => 'ref' in item && item.ref === worn.ref && (item.condition ?? null) === (worn.condition ?? null))?.quantity ?? 0;
  const put = (slot: EquipmentSlot, worn: WornItem) => onChange(equip(equipped, slot, worn, heldOf(worn), itemOf));
  // Both hands on one weapon: one place for both, which still takes a Shield
  const twoHanded = bothHands(equipped, itemOf);

  const target = (key: EquipmentSlot | 'portrait', fits: boolean, onDrop: (worn: WornItem & { fromSlot?: EquipmentSlot }) => void) => ({
    'data-fits': dragging ? (fits ? 'yes' : 'no') : undefined,
    'data-over': over === key || undefined,
    onDragOver: (event: DragEvent) => {
      if (!fits) return;
      event.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver((current) => (current === key ? null : current)),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setOver(null);
      const worn = readDragged(event);
      onDragEnd();
      if (worn) onDrop(worn);
    },
  });

  type Line = WornItem & { fromSlot?: EquipmentSlot };
  const refuels = (slot: EquipmentSlot, line: Line) => canRefuel(equipped, slot, itemOf(line.ref), itemOf);
  const takes = (slot: EquipmentSlot, line: Line) => line.fromSlot !== slot && ((fitsSlot(itemOf(line.ref), slot) && !blocked?.(line) && (!!line.fromSlot || !lock?.(line))) || refuels(slot, line));
  /** The slot of a place that takes a line: a weapon in both hands stands for two */
  const slotOf = (slot: EquipmentSlot, line: Line) => (takes(slot, line) ? slot : slot === 'mainHand' && twoHanded && takes('offHand', line) ? 'offHand' : null);
  const drop = (place: EquipmentSlot, line: Line) => {
    const slot = slotOf(place, line);
    if (!slot) return;
    if (refuels(slot, line)) return onRefuel(slot, line);
    // Moved from another slot: it leaves that one
    const base = line.fromSlot ? unequip(equipped, line.fromSlot) : equipped;
    const { fromSlot: _from, ...plain } = line;
    onChange(equip(base, slot, { ...plain, ...(line.fromSlot ? { fuel: equipped[line.fromSlot]?.fuel } : {}) }, heldOf(plain), itemOf));
  };

  /** What a slot does as a button: opens, is dragged from and dropped on */
  const slotProps = (slot: EquipmentSlot) => {
    const worn = equipped[slot];
    return {
      type: 'button' as const,
      'aria-haspopup': 'dialog' as const,
      title: worn ? formatMessage(t.slotDetails, { item: labelOf(worn) }) : undefined,
      onClick: () => (worn ? onDetails(slot, worn) : onChoose(slot)),
      draggable: worn ? true : undefined,
      onDragStart: worn
        ? (event: DragEvent) => {
            const dragged = { ref: worn.ref, ...(worn.condition ? { condition: worn.condition } : {}), fromSlot: slot };
            event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragged));
            event.dataTransfer.effectAllowed = 'move';
            onDragStart(dragged);
          }
        : undefined,
      onDragEnd: worn ? onDragEnd : undefined,
      ...target(slot, !!dragging && slotOf(slot, dragging) !== null, (line) => drop(slot, line)),
    };
  };
  const picture = (slot: EquipmentSlot) => {
    const worn = equipped[slot];
    const level = worn && levelOf(worn);
    return (
      <span className="realm-item-picture" data-empty={worn ? undefined : true}>
        <ItemSymbol image={worn && entryImage(itemOf(worn.ref))} icon={worn ? KIND_ICONS[cardKind(worn.ref, itemOf(worn.ref)?.data)] : SLOT_ICONS[slot]} className="realm-item-picture__frame" />
        {level && <WearStroke level={level} />}
        {worn && attunedRefs.includes(worn.ref) && <span className="realm-attune-dot realm-doll__attuned" data-on title={t.attunement.attuned} />}
      </span>
    );
  };
  const fuelOf = (slot: EquipmentSlot) => {
    const worn = equipped[slot];
    const light = worn ? itemUse(itemOf(worn.ref)).light : undefined;
    if (!worn || !light?.fuel) return null;
    return <span className={`block text-2xs leading-tight ${worn.fuel ? 'text-fg-muted' : 'text-warning'}`}>{worn.fuel ? formatMessage(t.fuel, { hours: worn.fuel }) : t.noFuel}</span>;
  };

  const bodySlot = (slot: EquipmentSlot) => {
    const worn = equipped[slot];
    return (
      <button key={slot} className="realm-doll__slot" data-slot={slot} {...slotProps(slot)}>
        {picture(slot)}
        <span aria-hidden="true" className={worn ? 'text-fg' : 'text-fg-muted'}>
          {t.slots[slot]}
        </span>
        {fuelOf(slot)}
        <span className="sr-only">
          {t.slots[slot]}: {worn ? labelOf(worn) : t.empty}
        </span>
      </button>
    );
  };
  const handSlot = (slot: 'mainHand' | 'offHand') => {
    const worn = equipped[slot];
    return (
      <button key={slot} className="realm-surface realm-doll__hand" {...slotProps(slot)}>
        {picture(slot)}
        <span className="min-w-0">
          <span className={`block break-words leading-tight ${worn ? 'font-serif text-lg font-semibold text-heading' : 'text-xs text-fg-muted'}`}>{worn ? labelOf(worn) : t.slots[slot]}</span>
          <span className="block text-2xs leading-tight text-fg-muted">{!worn ? t.empty : slot === 'mainHand' && twoHanded ? dictionary.characters.play.inBothHands : t.slots[slot]}</span>
          {fuelOf(slot)}
        </span>
      </button>
    );
  };
  const consumableFits = !!dragging && canUse(dragging.ref);

  return (
    <section aria-label={t.heading} className="realm-doll-room">
      <div className="realm-doll">
        {BODY.map(bodySlot)}
        <button type="button" className="realm-doll__portrait" aria-label={t.useConsumable} title={t.useConsumable} aria-haspopup="dialog" onClick={() => onPortrait(null)} {...target('portrait', consumableFits, (line) => canUse(line.ref) && onPortrait(line))}>
          {portrait}
        </button>
      </div>
      <div className="realm-doll__hands">
        {handSlot('mainHand')}
        {!twoHanded && handSlot('offHand')}
        <p className="realm-doll__attunement" aria-label={formatMessage(t.attunement.short, { count: attunedRefs.length, max: ATTUNEMENT_MAX })}>
          <span className="flex gap-2" aria-hidden="true">
            {Array.from({ length: ATTUNEMENT_MAX }, (_, index) => (
              <span key={index} className="realm-attune-dot" data-on={index < attunedRefs.length || undefined} />
            ))}
          </span>
          <span aria-hidden="true">{t.attunedShort}</span>
        </p>
      </div>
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
          onClose={() => onChoose(null)}
          blocked={blocked}
          lock={lock}
        />
      )}
    </section>
  );
}
