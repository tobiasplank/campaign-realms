/**
 * Containers of the inventory tab (redesign, stage 6): every Backpack, Sack,
 * Basket, Pouch or Quiver the character holds as a row with its fill, and a
 * window with its contents. Items dropped on a row go in; packed ones
 * dragged onto the item list are loose again. Packing changes no holdings.
 */
import { useState } from 'react';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/supplies';
import type { Container, Pack, PackLine } from '../../../lib/play/packs';
import type { DraggedLine, WornItem } from '../../../lib/play/equipment';
import { entryImage } from '../../../lib/srd/entryImage';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure, formatUnits } from '../../../lib/ui/units';
import { readDragged } from '../../play/itemDrag';
import ItemSymbol from './ItemSymbol';
import { KIND_ICONS } from './itemIcons';
import type { ItemOf } from './PaperDoll';
import '../../../styles/sheet.css';

const PackWindow = later(() => import('./PackWindow'));

export interface PacksPanelProps {
  containers: readonly Container[];
  packs: Record<string, Pack>;
  companions: readonly { id: string; name: string }[];
  itemOf: ItemOf;
  labelOf: (line: { ref: string; condition?: string }) => string;
  weightOf: (pack: Pack) => number;
  dictionary: TranslationDictionary;
  lang: string;
  /** The line being dragged; containers light up for anything but containers */
  dragging: DraggedLine | null;
  /** Lines that lie in no container and are not worn: what can be packed */
  loose: readonly PackLine[];
  /** Containers don't go into containers */
  canPack: (ref: string) => boolean;
  onDragStart: (line: DraggedLine) => void;
  onDragEnd: () => void;
  onPack: (key: string, line: DraggedLine) => void;
  onUnpack: (key: string, lines: readonly PackLine[]) => void;
  onRename: (key: string, name: string) => void;
  onAssign: (key: string, companion: string | null) => void;
  /** Shows the window of a packed item, or of the container itself */
  onDetails: (line: WornItem) => void;
}

/** The player's name for a container, otherwise what it is (numbered when there are several) */
export const packName = (container: Container, pack: Pack | undefined, labelOf: PacksPanelProps['labelOf']): string =>
  pack?.name ?? (container.index > 1 ? `${labelOf({ ref: container.ref })} ${container.index}` : labelOf({ ref: container.ref }));

export default function PacksPanel(props: PacksPanelProps) {
  const { containers, packs, companions, itemOf, labelOf, weightOf, dictionary, lang, dragging, canPack, onDragEnd, onPack } = props;
  const t = dictionary.packs;
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const opened = containers.find((container) => container.key === open);
  return (
    <section aria-labelledby="packs-heading">
      <h3 id="packs-heading" className="realm-sheet-title">
        {t.heading}
      </h3>
      <ul className="realm-surface realm-list-rule px-3 py-1">
        {containers.map((container) => {
          const pack = packs[container.key] ?? { items: [] };
          const weight = weightOf(pack);
          const count = pack.items.reduce((sum, line) => sum + line.quantity, 0);
          const tooHeavy = weight > container.capacity;
          const carrier = companions.find((companion) => companion.id === pack.companion);
          const fits = !!dragging && dragging.from !== container.key && canPack(dragging.ref);
          return (
            <li
              key={container.key}
              className="realm-item-drop"
              data-fits={dragging ? (fits ? 'yes' : 'no') : undefined}
              data-over={over === container.key || undefined}
              onDragOver={(event) => {
                if (!fits) return;
                event.preventDefault();
                setOver(container.key);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(event) => {
                event.preventDefault();
                setOver(null);
                const line = readDragged(event);
                onDragEnd();
                if (line && line.from !== container.key) onPack(container.key, line);
              }}
            >
              <button type="button" className="realm-sheet-hand realm-pack-row" aria-haspopup="dialog" onClick={() => setOpen(container.key)}>
                <span className="realm-item-picture">
                  <ItemSymbol image={entryImage(itemOf(container.ref))} icon={KIND_ICONS.container} className="realm-item-picture__frame" />
                </span>
                <span className="min-w-0">
                  <span className="block break-words font-serif text-lg leading-tight font-semibold text-heading">{packName(container, packs[container.key], labelOf)}</span>
                  <span className={`block text-2xs leading-snug ${tooHeavy ? 'text-danger' : 'text-fg-muted'}`}>
                    {[
                      formatMessage(t.weight, { weight: formatUnits(weight, 'pound', lang, 1), capacity: formatMeasure(container.capacity, 'pound', lang, 1) }),
                      count === 0 ? t.nothingIn : formatMessage(count === 1 ? t.oneIn : t.manyIn, { count }),
                      ...(tooHeavy ? [t.tooHeavy] : []),
                    ].join(', ')}
                  </span>
                  {carrier && <span className="block text-2xs leading-snug text-accent">{formatMessage(t.carriedByName, { name: carrier.name })}</span>}
                </span>
                <Icon name="chevron-right" className="text-fg-muted" />
              </button>
            </li>
          );
        })}
      </ul>
      {opened && <PackWindow {...props} container={opened} onClose={() => setOpen(null)} />}
    </section>
  );
}
