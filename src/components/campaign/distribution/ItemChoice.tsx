/**
 * Choosing a real item for something that is only words so far (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 5 and 6): an own search
 * above suggestions with their reason. Used when a text item is replaced
 * and when a player's request is answered.
 */
import { useMemo, useState, type ReactNode } from 'react';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import { formatPurse } from '../currency/labels';
import ItemSymbol from '../../character/sheet/ItemSymbol';
import { entryImage } from '../../../lib/srd/entryImage';
import { KIND_ICONS } from '../../character/sheet/itemIcons';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../i18n/parts/vocabulary';
import { copperToCoins } from '../../../lib/campaign/inventory';
import { pieceCost } from '../../../lib/items/bundles';
import { cardKind, cardRarity } from '../../../lib/items/cards';
import { closedState, suggestCandidates } from '../../../lib/items/exchangeItems';
import { suggestItems, type Suggestion, type SuggestReason } from '../../../lib/items/suggest';
import { earlierRefs, type TextBoard } from '../../../lib/items/textBoard';
import { parseContentRef } from '../../../lib/srd/content';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import ItemOption from '../shared/ItemOption';
import type { DistributionLedger } from './useDistributionLedger';
import '../../../styles/campaign.css';

const MATCHES_MAX = 8;
const ROWS = 'realm-surface realm-list-rule realm-picture-rows';
const NOBODY: ReadonlySet<string> = new Set();

/** Every item with its names, and the ones that fit the words; `item` has to stay the same object */
export function useItemSuggestions(ledger: DistributionLedger, board: TextBoard | null, item: { name: string; text?: string }) {
  const { items } = ledger;
  const candidates = useMemo(() => suggestCandidates(items, board?.carried ?? NOBODY), [items, board]);
  const suggestions = useMemo(() => suggestItems(item, candidates, board ? earlierRefs(board, item.name).map((value) => items.content.current(value)) : []), [item, candidates, board, items]);
  return { candidates, suggestions };
}

interface ItemChoiceProps {
  ledger: DistributionLedger;
  candidates: ReturnType<typeof suggestCandidates>;
  suggestions: readonly Suggestion[];
  picked: string | null;
  onPick: (ref: string) => void;
  /** What stands under an item only DM roles see */
  secretText: string;
  /** Below the suggestions, e.g. making a new item */
  children?: ReactNode;
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function ItemChoice({ ledger, candidates, suggestions, picked, onPick, secretText, children, dictionary, lang }: ItemChoiceProps) {
  const t = dictionary.textBoard;
  const { content } = ledger.items;
  const [search, setSearch] = useState('');
  const label = (value: string) => ledger.labelOf({ ref: value, quantity: 1 });
  const needle = search.trim().toLocaleLowerCase(lang);
  const matches = useMemo(() => {
    if (!needle) return [];
    const starts = (value: string) => Number(!value.toLocaleLowerCase(lang).startsWith(needle));
    return candidates
      .filter((candidate) => candidate.names.some((name) => name.toLocaleLowerCase(lang).includes(needle)))
      .map((candidate) => ({ ref: candidate.ref, name: ledger.labelOf({ ref: candidate.ref, quantity: 1 }) }))
      .sort((a, b) => starts(a.name) - starts(b.name) || compareLabels(a.name, b.name, lang));
  }, [candidates, needle, lang, ledger]);

  const reasonText = (reason: SuggestReason) => (reason.kind === 'matches' ? formatMessage(t.reasons.matches, { word: reason.word }) : t.reasons[reason.kind]);
  const option = (value: string, reason: string | null) => {
    const entry = content.get('item', value);
    if (!entry) return null;
    const rarity = cardRarity(entry.data);
    const facts = [
      parseContentRef(value)?.source === 'campaign' ? t.campaignItem : null,
      rarity === 'mundane' ? null : dictionary.vocabulary.rarities[rarity],
      pieceCost(entry) ? formatPurse(copperToCoins(pieceCost(entry) ?? 0, ledger.book), ledger.book, dictionary.currencies, lang) : null,
    ].filter(Boolean);
    return (
      <ItemOption key={value} chosen={picked === value} onChoose={() => onPick(value)} picture={<ItemSymbol image={entryImage(entry)} icon={KIND_ICONS[cardKind(value, entry.data)]} className="realm-text-item-icon" />} name={label(value)}>
        {(facts.length > 0 || reason) && <span className="realm-picture-rows__detail">{[reason, ...facts].filter(Boolean).join(' · ')}</span>}
        {closedState(ledger.items, value) === 'secret' && (
          <span className="realm-picture-rows__detail">
            <Icon name="eye-off" className="mr-1 inline align-[-0.125em]" />
            {secretText}
          </span>
        )}
      </ItemOption>
    );
  };

  const suggested = new Set(suggestions.map((entry) => entry.ref));
  // What was chosen in advance or found by searching stays in sight
  const extra = picked && !suggested.has(picked) && !matches.slice(0, MATCHES_MAX).some((entry) => entry.ref === picked) ? picked : null;

  return (
    <div role="radiogroup" aria-label={t.chooseItem} className="space-y-4">
      {extra && (
        <section>
          <h3 className="realm-field-label mb-1.5">{t.chosen}</h3>
          <div className={ROWS}>{option(extra, null)}</div>
        </section>
      )}
      <section className="space-y-3">
        <SearchField label={t.search} value={search} onChange={setSearch} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
        {needle && matches.length === 0 && <p className="text-xs text-fg-secondary">{t.noMatches}</p>}
        {matches.length > 0 && <div className={ROWS}>{matches.slice(0, MATCHES_MAX).map((entry) => option(entry.ref, null))}</div>}
        {matches.length > MATCHES_MAX && <p className="text-2xs text-fg-secondary">{formatMessage(t.moreMatches, { count: matches.length - MATCHES_MAX })}</p>}
      </section>
      <section>
        <h3 className="realm-field-label mb-1.5">{t.suggestions}</h3>
        {suggestions.length === 0 ? <p className="text-xs text-fg-secondary">{t.noSuggestions}</p> : <div className={ROWS}>{suggestions.map((entry) => option(entry.ref, reasonText(entry.reason)))}</div>}
        {children && <div className="mt-2 flex flex-wrap justify-center gap-x-3">{children}</div>}
      </section>
    </div>
  );
}
