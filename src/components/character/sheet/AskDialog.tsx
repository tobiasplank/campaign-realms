/**
 * Asking a Dungeon Master for a real item (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 6): for a new one, or in
 * place of a text item. The search knows only what the player may see
 * ([DOM-PLAYER-CHARACTERS]); whoever finds nothing leaves the choice to the
 * Dungeon Master.
 */
import { useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import NumberStepper from '../../base/NumberStepper';
import SearchField from '../../base/SearchField';
import TextField from '../../base/TextField';
import { formatPurse } from '../../campaign/currency/labels';
import type { RulesLabels } from '../labels';
import ItemSymbol from './ItemSymbol';
import { entryImage } from '../../../lib/srd/entryImage';
import { KIND_ICONS } from './itemIcons';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/itemRequests';
import '../../../i18n/parts/items';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import { copperToCoins, INVENTORY_LIMITS } from '../../../lib/campaign/inventory';
import type { ChangeDraft } from '../../../lib/campaign/inventoryStore';
import { askDraft, type Wish } from '../../../lib/campaign/itemRequests';
import type { TextItem } from '../../../lib/campaign/textReplace';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { cardKind } from '../../../lib/items/cards';
import { itemWeight } from '../../../lib/items/load';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { shownMessage } from '../../../lib/ui/serverMessage';
import { showToast } from '../../../lib/ui/toast';
import { formatMeasure } from '../../../lib/ui/units';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import { chooseByArrow } from '../../../lib/ui/choice-group';
import { clip } from '../../../lib/validate';
import '../../../styles/campaign.css';

const MATCHES_MAX = 6;
/** Left to the Dungeon Master */
const OPEN = 'open';

interface AskDialogProps {
  characterId: string;
  /** The text item it should replace; null asks for something new */
  from: TextItem | null;
  /** Requests of the character that are open */
  openCount: number;
  content: RulesContent;
  labels: RulesLabels;
  book: CurrencyBook;
  onAsk: (draft: ChangeDraft) => Promise<void>;
  onClose: () => void;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function AskDialog({ characterId, from, openCount, content, labels, book, onAsk, onClose, dictionary, lang }: AskDialogProps) {
  const t = dictionary.itemRequests;
  const [id] = useState(uuidV7);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(from ? OPEN : null);
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useDelayedFlag(sending);

  const items = useMemo(() => content.list('item').map((entry) => ({ entry, label: labels.entry('item', entry.ref) })), [content, labels]);
  const words = clip(search, INVENTORY_LIMITS.name);
  const needle = words.toLocaleLowerCase(lang);
  const matches = useMemo(() => {
    if (!needle) return [];
    const starts = (label: string) => Number(!label.toLocaleLowerCase(lang).startsWith(needle));
    return items.filter(({ label }) => label.toLocaleLowerCase(lang).includes(needle)).sort((a, b) => starts(a.label) - starts(b.label) || compareLabels(a.label, b.label, lang));
  }, [items, needle, lang]);
  const found = matches.slice(0, MATCHES_MAX);
  const chosen = picked && picked !== OPEN ? items.find(({ entry }) => entry.ref === picked) : undefined;
  // What was picked stays in sight while the search goes on
  const shown = chosen && !found.includes(chosen) ? [chosen, ...found] : found;
  const free = words || from?.name || '';
  const wish: Wish | null = chosen ? { ref: chosen.entry.ref } : picked === OPEN && free ? { name: free } : null;
  const full = openCount >= INVENTORY_LIMITS.requests;

  const send = async () => {
    if (!wish || full || sending) return;
    setSending(true);
    setError(null);
    try {
      await onAsk(askDraft(id, characterId, wish, quantity, message, from));
      showToast(formatMessage(t.sent, { item: chosen?.label ?? free }));
      onClose();
    } catch (err) {
      console.error('[inventory] Asking for an item failed:', err);
      setError(shownMessage(err, t.failed));
      setSending(false);
    }
  };

  return (
    <Dialog
      open
      title={from ? t.titleFrom : t.title}
      description={from ? formatMessage(t.introFrom, { item: from.name, count: from.quantity }) : t.intro}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <p className="min-w-0 basis-full text-2xs text-fg-secondary sm:mr-auto sm:basis-0 sm:grow">{formatMessage(full ? t.full : t.openCount, { count: openCount, max: INVENTORY_LIMITS.requests })}</p>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" icon="send" busy={busy} disabled={!wish || full || sending} onClick={() => void send()}>
            {t.send}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="space-y-3">
          <SearchField label={t.which} value={search} onChange={setSearch} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
          {needle && matches.length === 0 && <p className="text-xs text-fg-muted">{t.noMatches}</p>}
          {(shown.length > 0 || free) && (
            <div role="radiogroup" aria-label={t.which} className="space-y-2">
              {shown.map(({ entry, label }) => (
                <button key={entry.ref} type="button" role="radio" aria-checked={picked === entry.ref} className="realm-option-card realm-text-item-option" onKeyDown={chooseByArrow} onClick={() => setPicked(entry.ref)}>
                  <ItemSymbol image={entryImage(entry)} icon={KIND_ICONS[cardKind(entry.ref, entry.data)]} className="realm-text-item-icon" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-fg">{label}</span>
                    <span className="block text-2xs text-fg-muted">
                      {[entry.data.cost ? formatPurse(copperToCoins(entry.data.cost, book), book, dictionary.currencies, lang) : null, formatMeasure(itemWeight(entry), 'pound', lang)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {picked === entry.ref && <Icon name="check-circle" className="text-lg text-accent" />}
                </button>
              ))}
              {matches.length > MATCHES_MAX && <p className="text-2xs text-fg-muted">{formatMessage(t.moreMatches, { count: matches.length - MATCHES_MAX })}</p>}
              {free && (
                <button type="button" role="radio" aria-checked={picked === OPEN} className="realm-option-card realm-text-item-option" onKeyDown={chooseByArrow} onClick={() => setPicked(OPEN)}>
                  <span className="realm-text-item-icon" aria-hidden="true">
                    <Icon name="heart-handshake" />
                  </span>
                  <span className="min-w-0 break-words text-sm font-semibold text-fg">{words ? formatMessage(t.chooseFor, { text: words }) : t.choose}</span>
                  {picked === OPEN && <Icon name="check-circle" className="text-lg text-accent" />}
                </button>
              )}
            </div>
          )}
        </div>
        {!from && (
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-fg">{t.quantity}</p>
            <NumberStepper label={t.quantity} decreaseLabel={t.less} increaseLabel={t.more} value={quantity} min={1} max={INVENTORY_LIMITS.quantity} onChange={setQuantity} typeable />
          </div>
        )}
        <TextField label={t.message} placeholder={t.messagePlaceholder} rows={3} showCounter maxLength={INVENTORY_LIMITS.reason} value={message} onChange={setMessage} />
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}
