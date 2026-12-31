/**
 * Selling what a quest needs (plan 20261221_plan_next_stage/07, phase 3b):
 * asks before the pieces in the cart would leave too few for the quests of
 * the member, once per item and cart. Goods and cart both sell through it.
 */
import { useCallback, useRef, useState } from 'react';
import { useConfirmation } from '../base/ConfirmBar';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/questMarks';
import '../../i18n/parts/shops';
import type { QuestProtection } from '../../lib/quests/questMarks';
import { contentKey } from '../../lib/srd/content';
import { formatMessage } from '../../lib/ui/format';
import { heldKey, type CustomerState, type HandedLine } from './useCustomer';

const NONE: QuestProtection = { signs: () => [], short: () => null, asks: async () => null };

/** Where the piece was added: goods and cart may stand side by side, and the question shows once */
type Spot = 'goods' | 'cart';

export type Protection = ReturnType<typeof useProtection>;

interface ProtectionProps {
  customer: CustomerState;
  /** Null where the campaign has no quests */
  load: (() => Promise<QuestProtection>) | null;
  shopId: string;
  nameOf: (ref: string) => string;
  dictionary: TranslationDictionary;
}

export function useProtection({ customer, load, shopId, nameOf, dictionary }: ProtectionProps) {
  const t = dictionary.questMarks;
  const [loaded, setLoaded] = useState<QuestProtection | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const agreed = useRef(new Set<string>());
  const confirmation = useConfirmation(dictionary.shops.form.cancel);
  const protection = load ? loaded : NONE;

  /** Called when the tab for selling opens, which every sale begins with */
  const reload = useCallback(() => {
    if (!load) return undefined;
    let active = true;
    load().then(
      (next) => active && setLoaded(next),
      (err: unknown) => {
        console.error('[shops] Loading the items of quests failed:', err);
        if (active) setLoaded((before) => before ?? NONE);
      },
    );
    return () => {
      active = false;
    };
  }, [load]);

  // With what the cart held when it was asked: a question about an older number goes by itself
  const placeOf = (line: Pick<HandedLine, 'ref' | 'condition'>) => `${shopId} ${customer.characterId} ${heldKey(line.ref, line.condition)} ${customer.cart.sell[heldKey(line.ref, line.condition)]?.quantity ?? 0}`;
  const sell = async (line: HandedLine, spot: Spot) => {
    const place = placeOf(line);
    const kind = `${shopId} ${customer.characterId} ${contentKey(line.ref)}`;
    const inCart = customer.cart.sell[heldKey(line.ref, line.condition)]?.quantity ?? 0;
    // A yes holds as long as some of it lies in this cart
    if (!Object.values(customer.cart.sell).some((other) => contentKey(other.ref) === contentKey(line.ref))) agreed.current.delete(kind);
    const { here, elsewhere } = customer.leaving(line.ref);
    const leaving = { ref: line.ref, items: customer.holdings?.items ?? [], count: here - inCart + line.quantity, elsewhere };
    if (!protection || line.quantity <= inCart || agreed.current.has(kind) || !protection.short(leaving)) return customer.sell(line);
    if (checking) return;
    setChecking(place);
    const quest = await protection.asks(leaving, customer.characterId);
    setChecking(null);
    if (!quest) return customer.sell(line);
    confirmation.ask({
      key: `${spot} ${place}`,
      tone: 'warning',
      text: formatMessage(quest.use === 'bring' ? t.sellNeeded : t.sellAsk, { item: nameOf(line.ref), quest: quest.title }),
      label: t.sellAnyway,
      run: async () => {
        agreed.current.add(kind);
        customer.sell(line);
      },
    });
  };

  return {
    /** Known, so goods can be offered without missing a question */
    ready: protection !== null,
    reload,
    signs: protection?.signs ?? NONE.signs,
    sell: (line: HandedLine, spot: Spot) => void sell(line, spot),
    checking: (line: Pick<HandedLine, 'ref' | 'condition'>) => checking === placeOf(line),
    question: (line: Pick<HandedLine, 'ref' | 'condition'>, spot: Spot) => confirmation.bar(`${spot} ${placeOf(line)}`),
  };
}
