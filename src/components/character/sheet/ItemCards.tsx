/**
 * Items of the inventory tab (phase F2): as cards (B3) with a kind symbol,
 * the border and label follow the rarity, the card names kind, grip and the
 * item condition; or as a packing list grouped by kind (B2). Search, kind
 * chips (with "magic"), the sort (A–Z or rarity) and the view toggle sit
 * above. Cards with a rules item can be dragged onto the paper doll.
 */
import { InfoMarker } from './InfoDot';
import ConditionRing from './ConditionRing';
import type { conditionLevel } from '../../../lib/items/conditions';
import { KIND_ICONS } from './itemIcons';
import ItemSymbol from './ItemSymbol';
import type { SrdImage } from '../../../lib/srd/overrides';
import { useEffect, useMemo, useRef, useState } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import SelectField from '../../base/SelectField';
import SegmentedControl from '../../base/SegmentedControl';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import '../../../i18n/parts/vocabulary';
import { CARD_KINDS, CARD_STATES, DEFAULT_CARD_QUERY, filterCards, type CardFacts, type CardKind, type CardQuery } from '../../../lib/items/cards';
import type { Handedness, WornItem } from '../../../lib/play/equipment';
import { formatMessage } from '../../../lib/ui/format';
import { DRAG_TYPE } from '../../play/itemDrag';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

export interface ItemCard extends CardFacts {
  /** The rules item line (null for text items, which can't be worn) */
  line: WornItem | null;
  /** Picture of an SRD item (`entryImage`) */
  image?: SrdImage | null;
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

/** Rules items and text items show their details on a click */
const opens = (card: ItemCard) => card.line !== null || card.kind === 'text';

type ItemView = 'cards' | 'list';
const VIEW_KEY = 'realm-inventory-view';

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
  /** List items before the cards, e.g. requests that wait for a DM role */
  extra?: React.ReactNode;
}

export default function ItemCards({ cards, dictionary, lang, draggable, onDragStart, onDragEnd, onDetails, onRepair, onRemove, stateFilter = true, extra }: ItemCardsProps) {
  const t = dictionary.characters.equipment;
  const rarities = dictionary.vocabulary.rarities;
  const rarityName = (rarity: ItemCard['rarity']) => (rarity === 'mundane' ? t.mundane : rarities[rarity]);
  const [query, setQuery] = useState<CardQuery>(DEFAULT_CARD_QUERY);
  const [magic, setMagic] = useState(false);
  const [view, setView] = useState<ItemView>('cards');
  // The chosen view is kept per browser
  useEffect(() => {
    const stored = window.localStorage.getItem(VIEW_KEY);
    if (stored === 'cards' || stored === 'list') setView(stored);
  }, []);
  const changeView = (next: ItemView) => {
    setView(next);
    window.localStorage.setItem(VIEW_KEY, next);
  };
  const set = <K extends keyof CardQuery>(key: K, value: CardQuery[K]) => setQuery((current) => ({ ...current, [key]: value }));
  const shown = useMemo(() => filterCards(cards, query, lang).filter((card) => !magic || card.rarity !== 'mundane'), [cards, query, lang, magic]);
  // Only kinds the character holds get a chip
  const heldKinds = CARD_KINDS.filter((kind) => cards.some((card) => card.kind === kind));
  const hasMagic = cards.some((card) => card.rarity !== 'mundane');
  const chip = (pressed: boolean, label: string, onClick: () => void, key: string) => (
    <button key={key} type="button" className="realm-filter-chip" aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <div className="realm-items space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <SearchField label={t.search} hideLabel value={query.text} onChange={(text) => set('text', text)} placeholder={t.search} clearLabel={dictionary.ui.clearSearch} className="flex-1 min-w-52" />
        {stateFilter && <SelectField label={t.filterState} value={query.state} onChange={(state) => set('state', state)} options={CARD_STATES.map((state) => ({ value: state, label: t.states[state] }))} className="w-36" />}
        <SegmentedControl<'name' | 'rarity'>
          label={t.sort}
          value={query.sort === 'rarity' ? 'rarity' : 'name'}
          onChange={(sort) => set('sort', sort)}
          options={[
            { value: 'name', label: t.sortAz },
            { value: 'rarity', label: t.sorts.rarity },
          ]}
        />
        <SegmentedControl<ItemView>
          label={t.view}
          value={view}
          onChange={changeView}
          options={[
            { value: 'cards', label: t.views.cards },
            { value: 'list', label: t.views.list },
          ]}
        />
      </div>
      {(heldKinds.length > 1 || hasMagic) && (
        <div className="realm-filter-row" role="group" aria-label={t.filterKind}>
          {chip(query.kind === 'all' && !magic, t.all, () => {
            set('kind', 'all');
            setMagic(false);
          }, 'all')}
          {hasMagic && chip(magic, t.chips.magic, () => setMagic((on) => !on), 'magic')}
          {heldKinds.map((kind) => chip(query.kind === kind, t.chips[kind], () => set('kind', query.kind === kind ? 'all' : kind), kind))}
        </div>
      )}
      <div className="realm-items__scroll">
      {extra && <ul className="realm-item-grid mb-3">{extra}</ul>}
      {shown.length === 0 ? (
        <p className="py-6 text-center text-xs text-fg-muted">{t.noMatches}</p>
      ) : view === 'list' ? (
        <PackingList cards={shown} dictionary={dictionary} rarityName={rarityName} onDetails={onDetails} onRepair={onRepair} />
      ) : (
        <ul className="realm-item-grid">
          {shown.map((card) => {
            const dragOk = draggable && card.line !== null;
            return (
              <li
                key={card.key}
                className={`realm-item-card${card.unusable ? ' realm-unusable' : ''}`}
                data-entry={card.line?.ref}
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
                {/* The rarity takes its own line where the name would have no room beside it */}
                <div className={`flex items-start justify-between gap-2 ${card.rarity === 'mundane' ? '' : 'flex-wrap'}`}>
                  {card.level ? (
                    <ConditionRing level={card.level} image={card.image} icon={KIND_ICONS[card.kind]} label={card.condition ? formatMessage(dictionary.itemConditions.stageHouseRule, { stage: card.condition }) : undefined} />
                  ) : (
                    <ItemSymbol image={card.image} icon={KIND_ICONS[card.kind]} className="realm-item-card__icon" />
                  )}
                  <p className={`flex-1 break-words text-sm font-semibold text-fg ${card.rarity === 'mundane' ? 'min-w-0' : 'min-w-28'}`}>
                    {card.quantity > 1 && !card.measured && <span className="mr-1.5 font-mono text-fg-muted">{card.quantity}×</span>}
                    {opens(card) ? (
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
                  {opens(card) && <InfoMarker className="realm-info-dot--slide -mr-1 -mt-0.5" />}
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
                  {card.amount && ` · ${card.amount}`}
                </p>
                {card.kind === 'text' && <Tag className="self-start">{t.textItems.tag}</Tag>}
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
                {onRemove && opens(card) && <CountControl card={card} onRemove={onRemove} dictionary={dictionary} />}
                <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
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
    </div>
  );
}

/** Packing list (B2): a table grouped by kind under a gold rule; symbol, name with rarity, kind, count, amount and a three-dot menu per line */
function PackingList({
  cards,
  dictionary,
  rarityName,
  onDetails,
  onRepair,
}: {
  cards: readonly ItemCard[];
  dictionary: TranslationDictionary;
  rarityName: (rarity: ItemCard['rarity']) => string;
  onDetails: (card: ItemCard) => void;
  onRepair: (card: ItemCard) => void;
}) {
  const t = dictionary.characters.equipment;
  const groups = CARD_KINDS.map((kind) => [kind, cards.filter((card) => card.kind === kind)] as [CardKind, ItemCard[]]).filter(([, list]) => list.length > 0);
  const actions = (card: ItemCard): ActionMenuItem[] => [
    ...(opens(card) ? [{ id: 'details', label: dictionary.ui.details, icon: 'info' as const, onSelect: () => onDetails(card) }] : []),
    ...(card.canRepair ? [{ id: 'repair', label: dictionary.itemConditions.repair, icon: 'wrench' as const, onSelect: () => onRepair(card) }] : []),
  ];
  return (
    <div className="realm-pack-list">
      {groups.map(([kind, list]) => (
        <section key={kind} className="realm-pack-list__group">
          <h4 className="realm-pack-list__heading">
            {t.chips[kind]}
            <span className="realm-num text-fg-faint">{list.length}</span>
          </h4>
          <ul>
            {list.map((card) => {
              const menu = actions(card);
              return (
                <li key={card.key} className={`realm-pack-list__row${card.unusable ? ' realm-unusable' : ''}`} data-rarity={card.rarity} data-worn={card.worn || undefined}>
                  <ItemSymbol image={card.image} icon={KIND_ICONS[card.kind]} className="realm-item-card__icon realm-pack-list__icon" />
                  <span className="realm-pack-list__main">
                    {opens(card) ? (
                      <button type="button" className="realm-pack-list__name" aria-haspopup="dialog" onClick={() => onDetails(card)}>
                        {card.name}
                      </button>
                    ) : (
                      <span className="realm-pack-list__name">{card.name}</span>
                    )}
                    {card.alias}
                    {card.rarity === 'mundane' ? (
                      <span className="sr-only">{rarityName(card.rarity)}</span>
                    ) : (
                      <span className="realm-pack-list__rarity">{rarityName(card.rarity)}</span>
                    )}
                    {card.wornIn && (
                      <span className="realm-pack-list__worn" title={formatMessage(t.wornIn, { slot: card.wornIn })}>
                        <Icon name="shield-check" />
                        <span className="sr-only">{formatMessage(t.wornIn, { slot: card.wornIn })}</span>
                      </span>
                    )}
                    {card.attuned === true && <Icon name="sparkles" className="text-accent" label={t.attunement.attuned} />}
                  </span>
                  <span className="realm-pack-list__type">
                    {[t.kinds[card.kind], card.handed ? t.handed[card.handed] : null].filter(Boolean).join(' · ')}
                    {card.condition && <span className={card.unusable ? 'text-danger' : undefined}>{` · ${card.condition}`}</span>}
                  </span>
                  <span className="realm-pack-list__qty realm-num">{card.measured ? '' : `${card.quantity}×`}</span>
                  <span className="realm-pack-list__amount realm-num">{card.amount ?? ''}</span>
                  <span className="realm-pack-list__menu">{menu.length > 0 && <ActionMenu label={formatMessage(t.itemActions, { item: card.name })} items={menu} />}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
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
