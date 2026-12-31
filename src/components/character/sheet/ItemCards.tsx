/**
 * Items of the inventory tab (redesign, stage 6): one painted row each with
 * picture, name, what it does and where it is (worn, packed). Words filter by
 * kind (five at most, more kinds stand in the menu), the menu beside them sorts and switches to a short list without
 * pictures. A row opens the item's window and can be dragged onto a slot, a
 * container or the portrait. Long lists show their first rows.
 */
import { useEffect, useMemo, useState } from 'react';
import type { conditionLevel } from '../../../lib/items/conditions';
import { KIND_ICONS } from './itemIcons';
import ItemSymbol from './ItemSymbol';
import WearStroke from './WearStroke';
import type { SrdImage } from '../../../lib/srd/overrides';
import ActionMenu from '../../base/ActionMenu';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import '../../../i18n/parts/vocabulary';
import { CARD_KINDS, CARD_SORTS, DEFAULT_CARD_QUERY, filterCards, type CardFacts, type CardQuery } from '../../../lib/items/cards';
import type { WornItem } from '../../../lib/play/equipment';
import { formatMessage } from '../../../lib/ui/format';
import { DRAG_TYPE } from '../../play/itemDrag';
import '../../../styles/sheet.css';

export interface ItemCard extends CardFacts {
  /** The rules item line (null for text items, which can't be worn) */
  line: WornItem | null;
  /** Picture of an SRD item (`entryImage`) */
  image?: SrdImage | null;
  /** What it does ("2d4+2 hit points"), otherwise its kind and grip */
  effect: string;
  /** Name of the condition stage; `unusable` when it can't be used */
  condition: string | null;
  unusable: boolean;
  /** Where it is, as far as it isn't loose: worn, in which container */
  places: readonly string[];
  /** Length, liquid and weight of the line ("100 ft · 10 lb") */
  amount: string | null;
  /** Counted by length (rope): no count */
  measured?: boolean;
  /** Condition as a stroke below the picture (house rule); null without conditions or wear */
  level?: ReturnType<typeof conditionLevel>;
  /** Requires Attunement: whether the character is attuned to it (null: no Attunement needed or not tracked) */
  attuned?: boolean | null;
  /** The quest it belongs to ("Belongs to the quest ..."); null where it belongs to none the reader knows */
  quest: string | null;
  /** Matching search alias of the sheet search (SearchAlias) */
  alias?: React.ReactNode;
}

type ItemView = 'cards' | 'list';
const VIEW_KEY = 'realm-inventory-view';
/** Rows shown before "Show all"; a few more than that show at once */
const FIRST_ROWS = 7;
const SPARE_ROWS = 2;
const WORDS_MAX = 5;
/** Which kinds become words first; always the same, so the words don't change with what one carries more of */
const WORD_ORDER: readonly CardFacts['kind'][] = ['weapon', 'consumable', 'gear', 'container', 'armor', 'tool', 'clothing', 'ammunition', 'light', 'focus', 'text'];

interface ItemCardsProps {
  cards: readonly ItemCard[];
  dictionary: TranslationDictionary;
  lang: string;
  draggable: boolean;
  onDragStart: (line: WornItem) => void;
  onDragEnd: () => void;
  onDetails: (card: ItemCard) => void;
  /** List items before the rows, e.g. requests that wait for a DM role */
  extra?: React.ReactNode;
}

export default function ItemCards({ cards, dictionary, lang, draggable, onDragStart, onDragEnd, onDetails, extra }: ItemCardsProps) {
  const t = dictionary.characters.equipment;
  const [query, setQuery] = useState<CardQuery>(DEFAULT_CARD_QUERY);
  const [magic, setMagic] = useState(false);
  const [all, setAll] = useState(false);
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
  const matching = useMemo(() => filterCards(cards, query, lang).filter((card) => !magic || card.rarity !== 'mundane'), [cards, query, lang, magic]);
  const shown = all || matching.length <= FIRST_ROWS + SPARE_ROWS ? matching : matching.slice(0, FIRST_ROWS);
  // Only kinds the character holds get a word
  const heldKinds = CARD_KINDS.filter((kind) => cards.some((card) => card.kind === kind));
  const hasMagic = cards.some((card) => card.rarity !== 'mundane');
  // Five words at most, so they fit beside the menu; the others stand in the menu beside them
  const room = WORDS_MAX - 1 - (hasMagic ? 1 : 0);
  // One chosen in the menu takes the last place as long as it filters
  const ranked = WORD_ORDER.filter((kind) => heldKinds.includes(kind));
  const often = ranked.findIndex((kind) => kind === query.kind) >= room ? [...ranked.slice(0, room - 1), query.kind] : ranked.slice(0, room);
  const wordKinds = heldKinds.length > 1 ? heldKinds.filter((kind) => often.includes(kind)) : [];
  const menuKinds = heldKinds.length > 1 ? heldKinds.filter((kind) => !often.includes(kind)) : [];
  const toggleKind = (kind: CardFacts['kind']) => set('kind', query.kind === kind ? 'all' : kind);
  const word = (pressed: boolean, label: string, onClick: () => void, key: string) => (
    <button key={key} type="button" className={`realm-sheet-word${pressed ? ' realm-chosen' : ''}`} aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <div>
      <SearchField label={t.search} hideLabel value={query.text} onChange={(text) => set('text', text)} placeholder={t.search} clearLabel={dictionary.ui.clearSearch} />
      <div className="flex items-center gap-3">
        <div className="realm-item-words" role="group" aria-label={t.filterKind}>
          {word(query.kind === 'all' && !magic, t.all, () => {
            set('kind', 'all');
            setMagic(false);
          }, 'all')}
          {hasMagic && word(magic, t.chips.magic, () => setMagic((on) => !on), 'magic')}
          {wordKinds.map((kind) => word(query.kind === kind, t.chips[kind], () => toggleKind(kind), kind))}
        </div>
        <ActionMenu
          label={t.order}
          trigger={{ icon: 'list', className: 'realm-btn realm-btn--icon' }}
          heading={t.sort}
          items={[
            ...CARD_SORTS.map((sort) => ({ id: sort, label: t.sorts[sort], selected: query.sort === sort, onSelect: () => set('sort', sort) })),
            ...(['cards', 'list'] as const).map((option, index) => ({ id: option, label: t.views[option], selected: view === option, separated: index === 0, onSelect: () => changeView(option) })),
            ...menuKinds.map((kind, index) => ({ id: `kind-${kind}`, label: t.chips[kind], selected: query.kind === kind, separated: index === 0, onSelect: () => toggleKind(kind) })),
            { id: 'worn', label: t.onlyWorn, selected: query.state === 'worn', separated: true, onSelect: () => set('state', query.state === 'worn' ? 'all' : 'worn') },
          ]}
        />
      </div>
      {matching.length === 0 && !extra ? (
        <p className="py-6 text-center text-xs text-fg-muted">{t.noMatches}</p>
      ) : (
        <ul className="realm-surface realm-list-rule px-3 py-1" data-item-view={view}>
          {extra}
          {shown.map((card) => {
            const dragOk = draggable && card.line !== null;
            const kinds = [card.effect, card.condition, card.attuned === true ? t.attunedShort : null].filter(Boolean).join(', ');
            const count = card.quantity > 1 && !card.measured ? formatMessage(t.pieces, { count: card.quantity }) : null;
            return (
              <li
                key={card.key}
                data-entry={card.line?.ref}
                className={card.unusable ? 'realm-unusable' : undefined}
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
                <button type="button" className="realm-sheet-hand" aria-haspopup="dialog" onClick={() => onDetails(card)}>
                  <span className="realm-item-picture">
                    <ItemSymbol image={card.image} icon={KIND_ICONS[card.kind]} className="realm-item-picture__frame" />
                    {card.level && <WearStroke level={card.level} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block break-words font-serif text-lg leading-tight font-semibold text-heading">
                      {card.name}
                      {card.alias}
                    </span>
                    <span className="block text-xs leading-snug text-fg">
                      {card.rarity !== 'mundane' && (
                        <>
                          <span className="realm-rarity-name" data-rarity={card.rarity}>
                            {dictionary.vocabulary.rarities[card.rarity]}
                          </span>
                          {', '}
                        </>
                      )}
                      {kinds}
                    </span>
                    <span className="block text-2xs leading-snug text-fg-muted">{[count, ...card.places, card.amount].filter(Boolean).join(', ')}</span>
                    {card.quest && (
                      <span className="block break-words text-2xs leading-snug text-gold">
                        <Icon name="area-quests" className="mr-1 inline size-4 align-text-bottom" />
                        {card.quest}
                      </span>
                    )}
                    {card.attuned === false && <span className="block text-2xs leading-snug text-warning">{t.attunement.notAttuned}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {shown.length < matching.length && (
        <div className="mt-1 text-center">
          {/* "At hand" opens the rest when it leads to an item further down */}
          <Button variant="ghost" data-more-entries={matching.slice(shown.length).flatMap((card) => card.line?.ref ?? []).join(' ')} onClick={() => setAll(true)}>
            {formatMessage(t.showAll, { count: matching.length })}
          </Button>
        </div>
      )}
    </div>
  );
}
