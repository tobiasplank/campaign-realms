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
import ChoiceRows from '../../base/ChoiceRows';
import ConfirmButton from '../../base/ConfirmButton';
import Dialog from '../../base/Dialog';
import NumberStepper from '../../base/NumberStepper';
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
import { pieceCost } from '../../../lib/items/bundles';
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
  const copper = Math.round((pieceCost(entry) ?? 0) * quantity);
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
          <ConfirmButton variant="danger" size="md" confirmLabel={t.declineSure} disabled={working} onConfirm={() => onAnswer(null, {}, sentence)}>
            {t.decline}
          </ConfirmButton>
          <Button variant="primary" busy={busy} disabled={!given || working} onClick={() => given && void onAnswer(given, paid && payment ? payment : {}, sentence)}>
            {t.give}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {(request.message || from) && (
          <div className="space-y-1 text-sm text-fg-secondary">
            {request.message && <p className="whitespace-pre-wrap break-words">{formatMessage(dictionary.distributionHistory.reason, { text: request.message })}</p>}
            {from && <p>{formatMessage(t.replaces, { item: labelOf(from) })}</p>}
          </div>
        )}
        {modes.length > 1 && <ChoiceRows<Mode> label={t.how} value={mode} onChange={setMode} options={modes.map((value) => ({ value, label: t.modes[value], detail: formatMessage(t.modeDetails[value], { holder }) }))} />}
        {mode === 'other' && <ItemChoice ledger={ledger} candidates={candidates} suggestions={suggestions} picked={picked} onPick={setPicked} secretText={dictionary.textBoard.secretUntil} dictionary={dictionary} lang={lang} />}
        {(mode !== 'other' || entry) && (
          <div className="realm-surface flex flex-wrap items-center gap-3.5 p-3">
            <ItemSymbol image={entryImage(entry)} icon={entry ? KIND_ICONS[cardKind(entry.ref, entry.data)] : KIND_ICONS.text} className="realm-text-item-icon" />
            <span className="realm-picture-rows__name min-w-32 flex-1">{given && labelOf(given)}</span>
            <NumberStepper label={t.quantity} decreaseLabel={t.less} increaseLabel={t.more} value={quantity} min={1} max={INVENTORY_LIMITS.quantity} onChange={setQuantity} typeable />
          </div>
        )}
        {entry &&
          (copper > 0 ? (
            <div className="realm-surface px-4 py-3">
              <Toggle checked={paid && payment !== null} disabled={payment === null} onChange={setPaid} label={formatMessage(payment ? t.pays : t.cantPay, amounts)} description={formatMessage(payment ? t.has : t.hasFree, amounts)} />
            </div>
          ) : (
            <p className="text-2xs text-fg-muted">{t.noPrice}</p>
          ))}
        <TextField label={t.answer} maxLength={INVENTORY_LIMITS.reason} value={sentence} onChange={setSentence} />
      </div>
    </Dialog>
  );
}
