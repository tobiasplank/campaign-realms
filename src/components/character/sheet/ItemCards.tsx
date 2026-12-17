/**
 * Items of the inventory tab as cards: the border and label follow the
 * rarity, the card names kind, grip (one hand, two hands, either) and the
 * item condition. Search, filters (kind, rarity, worn or carried) and sorts
 * (name, rarity, quantity, weight, value) sit above the grid. Cards with a
 * rules item can be dragged onto the paper doll.
 */
import { InfoMarker } from './InfoDot';
import ConditionRing from './ConditionRing';
import type { conditionLevel } from '../../../lib/items/conditions';
import type { IconName } from '../../../lib/icons/registry.generated';
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import SelectField from '../../base/SelectField';
import type { TranslationDictionary } from '../../../i18n/en';
import { CARD_KINDS, CARD_RARITIES, CARD_SORTS, CARD_STATES, DEFAULT_CARD_QUERY, filterCards, type CardFacts, type CardQuery } from '../../../lib/items/cards';
import type { Handedness, WornItem } from '../../../lib/play/equipment';
import { formatMessage } from '../../../lib/ui/format';
import { DRAG_TYPE } from './PaperDoll';

export interface ItemCard extends CardFacts {
  /** The rules item line (null for free-text items, which can't be worn) */
  line: WornItem | null;
  handed: Handedness | null;
  /** Name of the condition stage; `unusable` when it can't be used */
  condition: string | null;
  unusable: boolean;
  /** Name of the slot it is worn in */
  wornIn: string | null;
  canRepair: boolean;
  /** Length, liquid and weight of the line ("100 ft · 10 lb") */
  amount: string | null;
  /** Counted by length (rope): no "2x" before the name */
  measured?: boolean;
  /** Uses left before the next condition stage (item condition house rule) */
  durability?: { left: number; total: number } | null;
  /** Condition ring (item condition house rule); null without conditions or wear */
  level?: ReturnType<typeof conditionLevel>;
  /** Requires Attunement: whether the character is attuned to it (null: no Attunement needed or not tracked) */
  attuned?: boolean | null;
  /** Matching search alias of the sheet search (SearchAlias) */
  alias?: React.ReactNode;
}


/** Icon in the condition ring per card kind */
const KIND_ICONS: Record<ItemCard['kind'], IconName> = {
  weapon: 'slot-weapon',
  armor: 'shield',
  clothing: 'slot-chest',
  focus: 'gem',
  light: 'sun',
  consumable: 'flask',
  container: 'backpack',
  ammunition: 'crosshair',
  tool: 'wrench',
  gear: 'package',
};

interface ItemCardsProps {
  cards: readonly ItemCard[];
  dictionary: TranslationDictionary;
  lang: string;
  draggable: boolean;
  onDragStart: (line: WornItem) => void;
  onDragEnd: () => void;
  onDetails: (card: ItemCard) => void;
  onRepair: (card: ItemCard) => void;
  /** Takes items of a card away (players remove their own); without it the card has no count control */
  onRemove?: (card: ItemCard, count: number) => void;
  /** Offer the worn/carried filter; off when worn items live in the paper doll slots instead of the cards */
  stateFilter?: boolean;
}

export default function ItemCards({ cards, dictionary, lang, draggable, onDragStart, onDragEnd, onDetails, onRepair, onRemove, stateFilter = true }: ItemCardsProps) {
  const t = dictionary.characters.equipment;
  const rarities = dictionary.contentWizard.vocabulary.rarities;
  const rarityName = (rarity: ItemCard['rarity']) => (rarity === 'mundane' ? t.mundane : rarities[rarity]);
  const [query, setQuery] = useState<CardQuery>(DEFAULT_CARD_QUERY);
  const set = <K extends keyof CardQuery>(key: K, value: CardQuery[K]) => setQuery((current) => ({ ...current, [key]: value }));
  const shown = useMemo(() => filterCards(cards, query, lang), [cards, query, lang]);
  // Only rarities the character holds are worth a filter entry
  const held = CARD_RARITIES.filter((rarity) => cards.some((card) => card.rarity === rarity));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <SearchField label={t.search} hideLabel value={query.text} onChange={(text) => set('text', text)} placeholder={t.search} clearLabel={dictionary.ui.clearSearch} className="flex-1 min-w-52" />
        <SelectField label={t.filterKind} value={query.kind} onChange={(kind) => set('kind', kind)} options={[{ value: 'all', label: t.all }, ...CARD_KINDS.map((kind) => ({ value: kind, label: t.kinds[kind] }))]} className="w-36" />
        {held.length > 1 && (
          <SelectField label={t.filterRarity} value={query.rarity} onChange={(rarity) => set('rarity', rarity)} options={[{ value: 'all', label: t.all }, ...held.map((rarity) => ({ value: rarity, label: rarityName(rarity) }))]} className="w-36" />
        )}
        {stateFilter && <SelectField label={t.filterState} value={query.state} onChange={(state) => set('state', state)} options={CARD_STATES.map((state) => ({ value: state, label: t.states[state] }))} className="w-36" />}
        <SelectField label={t.sort} value={query.sort} onChange={(sort) => set('sort', sort)} options={CARD_SORTS.map((sort) => ({ value: sort, label: t.sorts[sort] }))} className="w-36" />
      </div>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-xs text-fg-muted">{t.noMatches}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((card) => {
            const dragOk = draggable && card.line !== null;
            return (
              <li
                key={card.key}
                className={`realm-item-card${card.unusable ? ' realm-unusable' : ''}`}
                data-rarity={card.rarity}
                data-worn={card.worn || undefined}
                draggable={dragOk || undefined}
                onDragStart={
                  dragOk
                    ? (event) => {
                        event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(card.line));
                        event.dataTransfer.effectAllowed = 'move';
                        onDragStart(card.line!);
                      }
                    : undefined
                }
                onDragEnd={dragOk ? onDragEnd : undefined}
              >
                <div className="flex items-start justify-between gap-2">
                  {card.level && <ConditionRing level={card.level} icon={KIND_ICONS[card.kind]} label={card.condition ?? undefined} />}
                  <p className="min-w-0 flex-1 text-sm font-semibold text-fg">
                    {card.quantity > 1 && !card.measured && <span className="mr-1.5 font-mono text-fg-muted">{card.quantity}×</span>}
                    {card.line ? (
                      // Covers the whole card (::after): one click anywhere shows the details
                      <button type="button" className="realm-item-card__open" aria-haspopup="dialog" onClick={() => onDetails(card)}>
                        {card.name}
                      </button>
                    ) : (
                      card.name
                    )}
                    {card.alias}
                  </p>
                  {card.rarity === 'mundane' ? (
                    <span className="sr-only">{rarityName(card.rarity)}</span>
                  ) : (
                    <span className="realm-item-card__rarity">{rarityName(card.rarity)}</span>
                  )}
                  {card.line && <InfoMarker className="realm-info-dot--slide -mr-1 -mt-0.5" />}
                </div>
                <p className="text-2xs text-fg-muted">
                  {[t.kinds[card.kind], card.handed ? t.handed[card.handed] : null].filter(Boolean).join(' · ')}
                  {card.condition && (
                    <span className={card.unusable ? 'text-danger' : undefined}>
                      {' · '}
                      <span className="sr-only">{dictionary.itemConditions.condition}: </span>
                      {card.condition}
                    </span>
                  )}
                </p>
                {card.amount && <p className="text-2xs text-fg-faint">{card.amount}</p>}
                {card.attuned === true && (
                  <p className="flex items-center gap-1 text-2xs text-accent">
                    <Icon name="sparkles" />
                    {t.attunement.attuned}
                  </p>
                )}
                {card.attuned === false && <p className="text-2xs text-warning">{t.attunement.notAttuned}</p>}
                {card.durability && (
                  <p className={`text-2xs ${card.durability.left <= card.durability.total / 5 ? 'text-warning' : 'text-fg-faint'}`}>
                    {formatMessage(t.durabilityText, { left: card.durability.left, total: card.durability.total })}
                  </p>
                )}
                {onRemove && card.line && <CountControl card={card} onRemove={onRemove} dictionary={dictionary} />}
                <div className={`mt-auto flex flex-wrap items-center gap-3 pt-1${onRemove && card.line ? ' pr-28' : ''}`}>
                  {card.wornIn && (
                    <span className="flex items-center gap-1 text-2xs text-accent">
                      <Icon name="shield-check" />
                      {formatMessage(t.wornIn, { slot: card.wornIn })}
                    </span>
                  )}
                  <span className="ml-auto flex items-center gap-3">
                    {card.canRepair && (
                      <button type="button" className="realm-details-link realm-item-card__action" aria-haspopup="dialog" onClick={() => onRepair(card)}>
                        <Icon name="wrench" />
                        {dictionary.itemConditions.repair}
                      </button>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Count of a card, shown on hover (or focus) at the bottom right: minus,
 * the count and plus. Lowering it takes items away once the pointer or focus
 * leaves the card, or on Enter; plus only goes back up to what is held,
 * since only DM roles add items.
 */
function CountControl({ card, onRemove, dictionary }: { card: ItemCard; onRemove: (card: ItemCard, count: number) => void; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.equipment;
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? card.quantity;
  const set = (next: number) => setDraft(Math.max(0, Math.min(card.quantity, Math.round(next))));
  const commit = () => {
    if (draft !== null && draft < card.quantity) onRemove(card, card.quantity - draft);
    setDraft(null);
  };
  const wrap = useRef<HTMLDivElement>(null);
  // Leaving the card (pointer or focus) applies the new count
  useEffect(() => {
    const item = wrap.current?.closest('.realm-item-card');
    if (!item || draft === null) return;
    const onLeave = () => commit();
    const onFocusOut = (event: Event) => {
      const next = (event as FocusEvent).relatedTarget;
      if (!(next instanceof Node) || !item.contains(next)) commit();
    };
    item.addEventListener('mouseleave', onLeave);
    item.addEventListener('focusout', onFocusOut);
    return () => {
      item.removeEventListener('mouseleave', onLeave);
      item.removeEventListener('focusout', onFocusOut);
    };
  });
  const label = formatMessage(t.countOf, { item: card.name });
  return (
    <div ref={wrap} className="realm-item-count" data-changed={draft !== null && draft !== card.quantity ? true : undefined}>
      <button type="button" className="realm-item-count__step" onClick={() => set(shown - 1)} disabled={shown <= 0} aria-label={t.countLess} title={t.countLess}>
        <Icon name="minus" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        className="realm-item-count__input"
        min={0}
        max={card.quantity}
        value={shown}
        aria-label={label}
        onChange={(event) => set(Number(event.target.value) || 0)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') setDraft(null);
        }}
      />
      <button type="button" className="realm-item-count__step" onClick={() => set(shown + 1)} disabled={shown >= card.quantity} aria-label={t.countMore} title={shown >= card.quantity ? t.countAddHint : t.countMore}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
