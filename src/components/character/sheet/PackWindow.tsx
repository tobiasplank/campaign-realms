/**
 * Window of one container (redesign, stage 6): what is in it, what else can
 * go in, its name and who carries it. Everything a drag does on a computer
 * works here with a tap.
 */
import { useState } from 'react';
import ActionMenu from '../../base/ActionMenu';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import SearchField from '../../base/SearchField';
import TextField from '../../base/TextField';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/supplies';
import { cardKind } from '../../../lib/items/cards';
import type { DraggedLine } from '../../../lib/play/equipment';
import type { Container, PackLine } from '../../../lib/play/packs';
import { entryImage } from '../../../lib/srd/entryImage';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure, formatUnits } from '../../../lib/ui/units';
import { DRAG_TYPE } from '../../play/itemDrag';
import ItemSymbol from './ItemSymbol';
import { KIND_ICONS } from './itemIcons';
import { packName, type PacksPanelProps } from './PacksPanel';
import '../../../styles/sheet.css';

/** From here on a list of items can be searched */
const SEARCH_FROM = 8;

export default function PackWindow({ container, packs, companions, itemOf, labelOf, weightOf, dictionary, lang, loose, canPack, onDragStart, onDragEnd, onPack, onUnpack, onRename, onAssign, onDetails, onClose }: PacksPanelProps & { container: Container; onClose: () => void }) {
  const t = dictionary.packs;
  const pack = packs[container.key] ?? { items: [] };
  const name = packName(container, packs[container.key], labelOf);
  const weight = weightOf(pack);
  const carrier = companions.find((companion) => companion.id === pack.companion);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);
  const [query, setQuery] = useState('');
  const source = filling ? loose.filter((line) => canPack(line.ref)) : pack.items;
  const needle = query.trim().toLocaleLowerCase(lang);
  const shown = source.filter((line) => !needle || labelOf(line).toLocaleLowerCase(lang).includes(needle)).sort((a, b) => compareLabels(labelOf(a), labelOf(b)));
  const change = (next: boolean) => {
    setFilling(next);
    setQuery('');
  };
  const row = (line: PackLine) => {
    const label = labelOf(line);
    const rules = itemOf(line.ref);
    return (
      <li
        key={`${line.ref}|${line.condition ?? ''}`}
        className="flex items-center gap-2"
        draggable={!filling || undefined}
        onDragStart={
          filling
            ? undefined
            : (event) => {
                const dragged: DraggedLine = { ref: line.ref, ...(line.condition ? { condition: line.condition } : {}), from: container.key };
                event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragged));
                event.dataTransfer.effectAllowed = 'move';
                onDragStart(dragged);
              }
        }
        onDragEnd={onDragEnd}
      >
        <button
          type="button"
          className="realm-sheet-hand flex-1"
          aria-haspopup="dialog"
          onClick={() => {
            onClose();
            onDetails(line);
          }}
        >
          <span className="realm-item-picture">
            <ItemSymbol image={entryImage(rules)} icon={KIND_ICONS[cardKind(line.ref, rules?.data)]} className="realm-item-picture__frame" />
          </span>
          <span className="min-w-0">
            <span className="block break-words font-serif text-lg leading-tight font-semibold text-heading">{label}</span>
            {line.quantity > 1 && <span className="block text-2xs text-fg-muted">{formatMessage(dictionary.characters.equipment.pieces, { count: line.quantity })}</span>}
          </span>
        </button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={formatMessage(filling ? t.putInNamed : t.takeOut, { item: label })}
          onClick={() => (filling ? onPack(container.key, line) : onUnpack(container.key, [line]))}
        >
          {filling ? t.putIn : t.takeOutShort}
        </Button>
      </li>
    );
  };
  return (
    <DetailDrawer
      open
      title={name}
      picture={
        <span className="realm-item-picture">
          <ItemSymbol image={entryImage(itemOf(container.ref))} icon={KIND_ICONS.container} className="realm-item-picture__frame" />
        </span>
      }
      note={
        <span className={`text-xs ${weight > container.capacity ? 'text-danger' : 'text-fg-secondary'}`}>
          {[formatMessage(t.weight, { weight: formatUnits(weight, 'pound', lang, 1), capacity: formatMeasure(container.capacity, 'pound', lang, 1) }), ...(weight > container.capacity ? [t.tooHeavy] : [])].join(', ')}
        </span>
      }
      onClose={onClose}
      closeLabel={dictionary.ui.close}
    >
      <div className="space-y-4">
        {renaming !== null ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              onRename(container.key, renaming);
              setRenaming(null);
            }}
          >
            <TextField label={t.nameLabel} value={renaming} onChange={setRenaming} maxLength={60} className="min-w-40 flex-1" />
            <Button type="submit" icon="check">
              {dictionary.ui.save}
            </Button>
            <Button variant="ghost" onClick={() => setRenaming(null)}>
              {dictionary.ui.cancel}
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4">
            <Button variant="ghost" size="sm" icon="pencil" onClick={() => setRenaming(pack.name ?? '')}>
              {t.renameShort}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon="info"
              onClick={() => {
                onClose();
                onDetails({ ref: container.ref, ...(container.condition ? { condition: container.condition } : {}) });
              }}
            >
              {dictionary.ui.details}
            </Button>
            {companions.length > 0 && (
              <ActionMenu
                label={t.carriedBy}
                align="left"
                trigger={{ icon: 'chevron-down', leading: 'paw-print', className: 'realm-btn realm-btn--ghost realm-btn--sm', text: carrier ? formatMessage(t.carriedByName, { name: carrier.name }) : t.carriedBySelf }}
                items={[
                  { id: 'self', label: t.you, selected: !carrier, onSelect: () => onAssign(container.key, null) },
                  ...companions.map((companion) => ({ id: companion.id, label: companion.name, selected: carrier?.id === companion.id, onSelect: () => onAssign(container.key, companion.id) })),
                ]}
              />
            )}
          </div>
        )}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <h3 className="realm-sheet-title">{filling ? t.fillHeading : t.contents}</h3>
            {!filling && pack.items.length > 1 && (
              <Button variant="ghost" size="sm" onClick={() => onUnpack(container.key, pack.items)}>
                {t.unpackAll}
              </Button>
            )}
            <Button variant="ghost" size="sm" icon={filling ? 'arrow-left' : 'plus'} onClick={() => change(!filling)}>
              {filling ? t.contents : t.fill}
            </Button>
          </div>
          {source.length >= SEARCH_FROM && <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.search} clearLabel={dictionary.ui.clearSearch} className="mb-2" />}
          {shown.length > 0 ? <ul className="realm-surface realm-list-rule px-3 py-1">{shown.map(row)}</ul> : <p className="py-3 text-xs text-fg-muted">{needle ? t.noMatches : filling ? t.nothingLoose : t.empty}</p>}
        </div>
      </div>
    </DetailDrawer>
  );
}
