/**
 * Deciding one request for an item (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 6): the item as asked,
 * another one, or only a text item, how many, whether the character pays
 * for it, and a sentence for the player. Nothing is stored before "Give" or
 * "Decline".
 */
import { useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import NumberStepper from '../../base/NumberStepper';
import SegmentedControl from '../../base/SegmentedControl';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import { formatPurse } from '../currency/labels';
import ItemSymbol from '../../character/sheet/ItemSymbol';
import { entryImage } from '../../../lib/srd/entryImage';
import { KIND_ICONS } from '../../character/sheet/itemIcons';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/itemRequests';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import type { Purse } from '../../../lib/campaign/currency';
import { copperToCoins, INVENTORY_LIMITS, type ItemChange } from '../../../lib/campaign/inventory';
import { holdingsOf } from '../../../lib/campaign/inventoryStore';
import { freeCoins, paymentOf, type ItemRequest } from '../../../lib/campaign/itemRequests';
import { cardKind } from '../../../lib/items/cards';
import { closedState } from '../../../lib/items/exchangeItems';
import { certainSuggestion } from '../../../lib/items/suggest';
import { formatMessage } from '../../../lib/ui/format';
import { clip } from '../../../lib/validate';
import ItemChoice, { useItemSuggestions } from './ItemChoice';
import type { DistributionLedger } from './useDistributionLedger';
import '../../../styles/campaign.css';

type Mode = 'asked' | 'other' | 'text';

interface AnswerDialogProps {
  request: ItemRequest;
  ledger: DistributionLedger;
  holder: string;
  labelOf: (item: ItemChange) => string;
  /** The answer is being stored: `working` locks, `busy` shows it */
  working: boolean;
  busy: boolean;
  onAnswer: (given: ItemChange | null, payment: Purse, sentence: string) => Promise<void>;
  onClose: () => void;
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function AnswerDialog({ request, ledger, holder, labelOf, working, busy, onAnswer, onClose, dictionary, lang }: AnswerDialogProps) {
  const t = dictionary.itemRequests;
  const { wish, from } = request;
  const { content } = ledger.items;
  const { book } = ledger;
  const wished = 'ref' in wish ? (content.get('item', content.current(wish.ref))?.ref ?? null) : null;
  // The name of a rules or campaign item can be longer than a text item's may be
  const words = clip(from && 'name' in from ? from.name : labelOf(wish), INVENTORY_LIMITS.name);
  const looked = useMemo(() => ({ name: words }), [words]);
  const { candidates, suggestions } = useItemSuggestions(ledger, ledger.board, looked);
  const [mode, setMode] = useState<Mode>(wished ? 'asked' : 'other');
  const [picked, setPicked] = useState(() => (wished ? null : certainSuggestion(suggestions)));
  const [quantity, setQuantity] = useState(wish.quantity);
  const [paid, setPaid] = useState(false);
  const [sentence, setSentence] = useState('');

  const chosen = mode === 'asked' ? wished : mode === 'other' && picked ? content.current(picked) : null;
  const entry = chosen ? content.get('item', chosen) : null;
  const purse = holdingsOf(ledger.entries, request.characterId, book, ledger.equipment.get(request.characterId), ledger.conditions).coins;
  const copper = Math.round((entry?.data.cost ?? 0) * quantity);
  const payment = copper > 0 ? paymentOf(freeCoins(purse, ledger.entries, request.characterId), copper, book) : null;
  const amounts = {
    holder,
    price: formatPurse(copperToCoins(copper, book), book, dictionary.currencies, lang),
    held: formatPurse(purse, book, dictionary.currencies, lang) || '0',
  };
  const given: ItemChange | null = mode === 'text' ? { name: words, quantity } : entry ? { ref: entry.ref, quantity } : null;
  const secret = entry !== null && closedState(ledger.items, entry.ref) === 'secret';
  // Whoever starts from a text item has the text already
  const modes: Mode[] = [...(wished ? (['asked'] as const) : []), 'other', ...(from ? [] : (['text'] as const))];

  return (
    <Dialog
      open
      title={formatMessage(t.from, { holder })}
      description={[labelOf(wish), formatMessage(dictionary.characters.equipment.textItems.pieces, { count: wish.quantity })].join(' · ')}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          {secret && entry && (
            <Alert tone="warning" className="basis-full">
              {formatMessage(t.opens, { item: labelOf({ ref: entry.ref, quantity }) })}
            </Alert>
          )}
          <Button variant="ghost" icon="close" tone="danger-hover" disabled={working} onClick={() => void onAnswer(null, {}, sentence)}>
            {t.decline}
          </Button>
          <Button variant="primary" icon="check" busy={busy} disabled={!given || working} onClick={() => given && void onAnswer(given, paid && payment ? payment : {}, sentence)}>
            {t.give}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {request.message && <blockquote className="whitespace-pre-wrap break-words border-l-2 border-line-gold pl-3 text-sm text-fg-secondary">{request.message}</blockquote>}
        {from && (
          <p className="flex items-start gap-2 text-sm text-fg-secondary">
            <Icon name="swap" className="mt-0.5 shrink-0 text-accent" />
            {formatMessage(t.replaces, { item: labelOf(from) })}
          </p>
        )}
        {modes.length > 1 && <SegmentedControl<Mode> label={t.how} value={mode} onChange={setMode} options={modes.map((value) => ({ value, label: t.modes[value] }))} />}
        {mode === 'other' && <ItemChoice ledger={ledger} candidates={candidates} suggestions={suggestions} picked={picked} onPick={setPicked} secretText={dictionary.textBoard.secretUntil} dictionary={dictionary} lang={lang} />}
        {(mode !== 'other' || entry) && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line-subtle bg-surface-sunken p-3">
            <ItemSymbol image={entryImage(entry)} icon={entry ? KIND_ICONS[cardKind(entry.ref, entry.data)] : KIND_ICONS.text} className="realm-text-item-icon" />
            <span className="min-w-0 grow break-words text-sm font-semibold text-fg">{given && labelOf(given)}</span>
            <NumberStepper label={t.quantity} decreaseLabel={t.less} increaseLabel={t.more} value={quantity} min={1} max={INVENTORY_LIMITS.quantity} onChange={setQuantity} typeable />
          </div>
        )}
        {mode === 'text' && <p className="text-2xs text-fg-muted">{formatMessage(t.textHint, { holder })}</p>}
        {entry &&
          (copper > 0 ? (
            <Toggle checked={paid && payment !== null} disabled={payment === null} onChange={setPaid} label={formatMessage(payment ? t.pays : t.cantPay, amounts)} />
          ) : (
            <p className="text-2xs text-fg-muted">{t.noPrice}</p>
          ))}
        <TextField label={t.answer} maxLength={INVENTORY_LIMITS.reason} value={sentence} onChange={setSentence} />
      </div>
    </Dialog>
  );
}
