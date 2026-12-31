/**
 * Items of the party chest as rows (plan
 * 20261221_plan_next_stage/06_text_items.md, redesign step 19): picture or
 * symbol, name and count; a click opens the details, where members ask to
 * take an item out.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import PictureRow from '../../base/PictureRow';
import NumberStepper from '../../base/NumberStepper';
import SearchField from '../../base/SearchField';
import SelectField from '../../base/SelectField';
import SrdAvatar from '../../base/SrdAvatar';
import TextField from '../../base/TextField';
import RulesText from '../../base/RulesText';
import ItemSymbol from '../../character/sheet/ItemSymbol';
import { itemFacts } from '../../character/sheet/itemFacts';
import { KIND_ICONS } from '../../character/sheet/itemIcons';
import RarityName from '../../character/sheet/RarityName';
import QuestSign from '../../quests/QuestSign';
import { useQuestMarks } from '../../quests/useQuestMarks';
import TextItemPicture from '../../character/sheet/TextItemPicture';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../i18n/parts/vocabulary';
import '../../../i18n/parts/trades';
import '../../../styles/campaign.css';
import '../../../styles/play.css';
import '../../../styles/sheet.css';
import type { Locale } from '../../../i18n';
import { type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { INVENTORY_LIMITS, itemKey, piecesOf, type HeldItem, type ItemChange } from '../../../lib/campaign/inventory';
import { cardKind, cardRarity } from '../../../lib/items/cards';
import { itemLength, itemWeight } from '../../../lib/items/load';
import { entryImage } from '../../../lib/srd/entryImage';
import { useSrdPictures } from '../../../lib/srd/useSrdPicture';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure } from '../../../lib/ui/units';
import type { ItemTexts } from './itemTexts';
import { isTooLarge } from '../../../lib/campaign/inventoryStore';

/** So many items show before "show all", which also brings the search */
const SHOWN = 5;

interface HeldItemsProps {
  items: readonly HeldItem[];
  texts: ItemTexts;
  book: CurrencyBook;
  /** Line under the name in the details, with {count}; without it nothing stands there */
  countText?: string;
  /** Members ask for an item of the party chest, for one of their characters */
  withdraw?: { characters: { id: string; name: string }[]; onWithdraw: (characterId: string, coins: Purse, items: ItemChange[], reason: string) => Promise<void> };
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function HeldItems({ items, texts, book, countText, withdraw, dictionary, lang }: HeldItemsProps) {
  const t = dictionary.partyStorage;
  const e = dictionary.characters.equipment;
  const { content, labels, conditionOf } = texts;
  // Also without items: what the page asks for must not say whether someone holds any ([SEC-1])
  useSrdPictures('item');
  const quests = useQuestMarks(true);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const item = items.find((entry) => itemKey(entry) === openKey) ?? null;
  const rules = item && 'ref' in item ? content.get('item', item.ref) : null;

  const amountOf = (entry: HeldItem): string | null => {
    const known = 'ref' in entry ? content.get('item', entry.ref) : null;
    if (!known) return null;
    const length = itemLength(known);
    return [length ? formatMeasure(length * entry.quantity, 'foot', lang) : '', itemWeight(known) > 0 ? formatMeasure(itemWeight(known) * entry.quantity, 'pound', lang) : '']
      .filter(Boolean)
      .map((measure) => measure.replaceAll(' ', '\u00a0'))
      .join(' · ');
  };
  const cards = items
    .map((entry) => {
      const known = 'ref' in entry ? content.get('item', entry.ref) : null;
      const kind = 'ref' in entry ? cardKind(entry.ref, known?.data) : 'text';
      return { key: itemKey(entry), quest: quests.signs(entry)[0] ?? null, name: 'ref' in entry ? labels.entry('item', entry.ref) : entry.name, quantity: entry.quantity, kind, image: entryImage(known), rarity: cardRarity(known?.data), line: [conditionOf(entry), amountOf(entry)].filter(Boolean).join(' · ') };
    })
    .sort((a, b) => compareLabels(a.name, b.name, lang));
  const needle = query.trim().toLocaleLowerCase(lang);

  const facts = rules && item ? itemFacts(rules, { condition: conditionOf(item), labels, book, dictionary, lang }) : [];
  const shown = all ? cards.filter((card) => !needle || card.name.toLocaleLowerCase(lang).includes(needle)) : cards.slice(0, SHOWN);

  if (items.length === 0) return null;
  return (
    <div className="space-y-2">
      {all && <SearchField label={e.search} hideLabel value={query} onChange={setQuery} placeholder={e.search} clearLabel={dictionary.ui.clearSearch} />}
      {shown.length === 0 && <p className="py-4 text-center text-xs text-fg-muted">{e.noMatches}</p>}
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {shown.map((card) => (
          <PictureRow
            key={card.key}
            id={card.key}
            picture={<ItemSymbol image={card.image} icon={KIND_ICONS[card.kind]} className="realm-text-item-icon" />}
            name={card.name}
            detail={
              <>
                {countText && formatMessage(countText, { count: card.quantity.toLocaleString(lang) })}
                {card.rarity !== 'mundane' && (
                  <>
                    {', '}
                    <span className="realm-rarity-name" data-rarity={card.rarity}>
                      {dictionary.vocabulary.rarities[card.rarity]}
                    </span>
                  </>
                )}
                {card.line && <span className="block">{card.line}</span>}
                {card.quest && <QuestSign quest={card.quest} dictionary={dictionary} />}
              </>
            }
            onOpen={() => setOpenKey(card.key)}
          />
        ))}
      </ul>
      {cards.length > SHOWN && (
        <div className="text-center">
          <Button
            variant="ghost"
            aria-expanded={all}
            onClick={() => {
              setAll(!all);
              setQuery('');
            }}
          >
            {all ? t.showFewer : formatMessage(t.showAll, { count: cards.length })}
          </Button>
        </div>
      )}
      <DetailDrawer
        open={item !== null}
        title={item ? ('ref' in item ? labels.entry('item', item.ref) : item.name) : ''}
        note={item && <RarityName rarity={cardRarity(rules?.data)} dictionary={dictionary} />}
        subtitle={item && countText ? formatMessage(countText, { count: item.quantity }) : undefined}
        picture={item && <SrdAvatar kind="item" image={entryImage(rules)} size="md" shape="square" fallback={KIND_ICONS['ref' in item ? cardKind(item.ref, rules?.data) : 'text']} />}
        onClose={() => setOpenKey(null)}
        closeLabel={dictionary.ui.close}
        footer={item && withdraw && withdraw.characters.length > 0 ? <TakeOut key={openKey} item={item} {...withdraw} onDone={() => setOpenKey(null)} dictionary={dictionary} /> : undefined}
      >
        {item && (
          <div className="space-y-4">
            {quests.signs(item).length > 0 && (
              <ul className="space-y-1 text-xs">
                {quests.signs(item).map((quest) => (
                  <li key={quest.questId}>
                    <QuestSign quest={quest} dictionary={dictionary} />
                  </li>
                ))}
              </ul>
            )}
            {facts.length > 0 && (
              <dl className="realm-item-facts">
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {'name' in item && item.image && <TextItemPicture image={item.image} name={item.name} label={e.textItems.pictureOf} />}
            {'name' in item && <p className="whitespace-pre-wrap break-words text-sm text-fg-secondary">{item.text ?? (item.mark ? e.textItems.descriptionMissing : e.textItems.noDescription)}</p>}
            {rules && labels.text(rules.description) && <RulesText text={labels.text(rules.description)} />}
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}

/** Asks for the open item: how many, for whom and why */
function TakeOut({ item, characters, onWithdraw, onDone, dictionary }: NonNullable<HeldItemsProps['withdraw']> & { item: HeldItem; onDone: () => void; dictionary: TranslationDictionary }) {
  const t = dictionary.partyStorage;
  const [count, setCount] = useState(1);
  const [character, setCharacter] = useState(characters[0].id);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onWithdraw(character, {}, [piecesOf(item, count)], reason.trim());
      onDone();
    } catch (err) {
      console.error('[party storage] Request failed:', err);
      setError(isTooLarge(err) ? dictionary.trades.tooLarge : t.actionFailed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-wrap items-start gap-3">
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-fg">{t.count}</p>
          <NumberStepper label={t.count} decreaseLabel={t.lessOf} increaseLabel={t.moreOf} value={count} min={1} max={Math.min(item.quantity, INVENTORY_LIMITS.quantity)} onChange={setCount} />
        </div>
        {characters.length > 1 && <SelectField label={t.character} value={character} onChange={setCharacter} options={characters.map(({ id, name }) => ({ value: id, label: name }))} className="min-w-40 flex-1" />}
        <TextField label={t.reason} value={reason} onChange={setReason} maxLength={INVENTORY_LIMITS.reason} className="min-w-40 flex-1" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-2xs text-fg-muted">{t.withdrawHint}</p>
        <Button variant="primary" size="sm" icon="package" busy={busy} disabled={busy} onClick={() => void submit()}>
          {t.withdraw}
        </Button>
      </div>
    </div>
  );
}
