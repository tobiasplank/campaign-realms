/**
 * Packs under the paper doll: every Backpack, Sack, Basket, Pouch or Quiver
 * the character holds, with its contents, weight against capacity, the
 * player's name for it and who carries it (the character or a companion).
 * Item cards dropped on a pack go in; pack lines dragged onto the item list
 * (or taken out) are loose again. Packing changes no holdings.
 */
import { useState, type DragEvent } from 'react';
import ActionMenu from '../../base/ActionMenu';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import TextField from '../../base/TextField';
import SearchField from '../../base/SearchField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/supplies';
import type { Container, Pack, PackLine } from '../../../lib/play/packs';
import { parseDraggedLine, type DraggedLine } from '../../../lib/play/equipment';
import { formatMessage } from '../../../lib/ui/format';
import { DRAG_TYPE } from './PaperDoll';
import { formatMeasure } from '../../../lib/ui/units';
import '../../../styles/sheet.css';

export type { DraggedLine };

export const readDragged = (event: DragEvent): DraggedLine | null => {
  try {
    const value: unknown = JSON.parse(event.dataTransfer.getData(DRAG_TYPE));
    return parseDraggedLine(value);
  } catch {
    return null;
  }
};

interface PacksPanelProps {
  containers: readonly Container[];
  packs: Record<string, Pack>;
  companions: readonly { id: string; name: string }[];
  labelOf: (line: { ref: string; condition?: string }) => string;
  weightOf: (pack: Pack) => number;
  dictionary: TranslationDictionary;
  lang: string;
  /** The line being dragged; packs light up for anything but containers */
  dragging: DraggedLine | null;
  /** Containers don't go into packs */
  canPack: (ref: string) => boolean;
  onDragStart: (line: DraggedLine) => void;
  onDragEnd: () => void;
  onPack: (key: string, line: DraggedLine) => void;
  onUnpack: (key: string, line: PackLine) => void;
  onRename: (key: string, name: string) => void;
  onAssign: (key: string, companion: string | null) => void;
  /** Shows the details of a packed item */
  onDetails: (line: PackLine) => void;
}

export default function PacksPanel(props: PacksPanelProps) {
  const t = props.dictionary.packs;
  const [query, setQuery] = useState('');
  if (props.containers.length === 0) return null;
  const needle = query.trim().toLocaleLowerCase(props.lang);
  const anyPacked = props.containers.some((container) => (props.packs[container.key]?.items.length ?? 0) > 0);
  // While searching, packs show only matching lines; packs without a match (and a name that doesn't match) are left out
  const matches = (container: Container): Pack | null => {
    const pack = props.packs[container.key] ?? { items: [] };
    if (!needle) return pack;
    const named = (pack.name ?? props.labelOf({ ref: container.ref })).toLocaleLowerCase(props.lang).includes(needle);
    const items = pack.items.filter((line) => props.labelOf(line).toLocaleLowerCase(props.lang).includes(needle));
    return named ? pack : items.length > 0 ? { ...pack, items } : null;
  };
  const shown = props.containers.flatMap((container) => {
    const pack = matches(container);
    return pack ? [{ container, pack }] : [];
  });
  return (
    <section aria-labelledby="packs-heading" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="packs-heading" className="font-serif text-lg font-bold text-heading">
            {t.heading}
          </h3>
          <p className="text-2xs text-fg-muted">{t.hint}</p>
        </div>
        {anyPacked && (
          <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.search} clearLabel={props.dictionary.ui.clearSearch} className="w-full sm:w-64" />
        )}
      </div>
      {shown.length === 0 ? (
        <p className="py-4 text-center text-xs text-fg-muted">{t.noMatches}</p>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {shown.map(({ container, pack }) => (
            <PackCard key={container.key} container={container} pack={pack} total={props.packs[container.key] ?? pack} {...props} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PackCard({
  container,
  pack,
  companions,
  labelOf,
  weightOf,
  dictionary,
  lang,
  dragging,
  canPack,
  onDragStart,
  onDragEnd,
  onPack,
  onUnpack,
  onRename,
  onAssign,
  onDetails,
  total,
}: PacksPanelProps & { container: Container; pack: Pack; total: Pack }) {
  const t = dictionary.packs;
  const [over, setOver] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const fits = !!dragging && dragging.from !== container.key && canPack(dragging.ref);
  // Weight of everything in it, also while a search shows only some lines
  const weight = weightOf(total);
  const carrier = companions.find((companion) => companion.id === pack.companion);
  const title = pack.name ?? (container.index > 1 ? `${labelOf({ ref: container.ref })} ${container.index}` : labelOf({ ref: container.ref }));

  return (
    <li
      className="realm-pack"
      data-fits={dragging ? (fits ? 'yes' : 'no') : undefined}
      data-over={over || undefined}
      onDragOver={(event) => {
        if (!fits) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const line = readDragged(event);
        onDragEnd();
        if (line && line.from !== container.key) onPack(container.key, line);
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        {renaming !== null ? (
          <form
            className="flex flex-1 flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              onRename(container.key, renaming);
              setRenaming(null);
            }}
          >
            <TextField label={t.nameLabel} value={renaming} onChange={setRenaming} maxLength={60} className="min-w-40 flex-1" />
            <Button type="submit" size="sm" icon="check">
              {dictionary.ui.save}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRenaming(null)}>
              {dictionary.ui.cancel}
            </Button>
          </form>
        ) : (
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 font-semibold text-fg">
              <Icon name="package" className="text-accent" />
              <button type="button" className="realm-pack__name truncate" aria-haspopup="dialog" onClick={() => onDetails({ ref: container.ref, quantity: 1 })}>
                {title}
              </button>
            </p>
            <p className="text-2xs text-fg-muted">
              {pack.name && <span>{labelOf({ ref: container.ref })} · </span>}
              <span className={weight > container.capacity ? 'text-danger' : undefined}>
                {formatMessage(t.weight, { weight: formatMeasure(weight, 'pound', lang, 1), capacity: formatMeasure(container.capacity, 'pound', lang, 1) })}
                {weight > container.capacity && ` · ${t.tooHeavy}`}
              </span>
            </p>
          </div>
        )}
        {renaming === null && (
          <span className="flex items-center gap-1">
            {companions.length > 0 && (
              <ActionMenu
                label={t.carriedBy}
                trigger={{ icon: 'paw-print', className: 'realm-btn realm-btn--ghost realm-btn--sm', text: carrier ? carrier.name : t.you }}
                items={[
                  { id: 'self', label: t.you, selected: !carrier, onSelect: () => onAssign(container.key, null) },
                  ...companions.map((companion) => ({ id: companion.id, label: companion.name, selected: carrier?.id === companion.id, onSelect: () => onAssign(container.key, companion.id) })),
                ]}
              />
            )}
            <Button size="sm" variant="ghost" icon="pencil" aria-label={formatMessage(t.rename, { name: title })} onClick={() => setRenaming(pack.name ?? '')} />
          </span>
        )}
      </div>
      <div className="realm-pack__fill" data-over={weight > container.capacity || undefined} aria-hidden="true">
        <span style={{ width: `${container.capacity > 0 ? Math.min(100, (weight / container.capacity) * 100) : 0}%` }} />
      </div>
      {carrier && <p className="text-2xs text-accent">{formatMessage(t.carriedByName, { name: carrier.name })}</p>}
      {pack.items.length === 0 ? (
        <p className="realm-pack__empty">{t.empty}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {pack.items.map((line) => (
            <li
              key={`${line.ref}|${line.condition ?? ''}`}
              className="realm-pack__line"
              draggable
              onDragStart={(event) => {
                const dragged: DraggedLine = { ref: line.ref, ...(line.condition ? { condition: line.condition } : {}), from: container.key };
                event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragged));
                event.dataTransfer.effectAllowed = 'move';
                onDragStart(dragged);
              }}
              onDragEnd={onDragEnd}
            >
              {line.quantity > 1 && <span className="font-mono text-fg-muted">{line.quantity}×</span>}
              <button type="button" className="realm-pack__name" aria-haspopup="dialog" onClick={() => onDetails(line)}>
                {labelOf(line)}
              </button>
              <button type="button" className="realm-pack__out" aria-label={formatMessage(t.takeOut, { item: labelOf(line) })} title={formatMessage(t.takeOut, { item: labelOf(line) })} onClick={() => onUnpack(container.key, line)}>
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
