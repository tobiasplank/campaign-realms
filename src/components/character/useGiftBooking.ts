/**
 * Books gifts of homebrew grants in the owner's browser (plan
 * documentation/20261215_plan_homebrew_mechanics_and_reserve.md, phase M6):
 * every gift the approved build owes and the ledger doesn't hold yet becomes
 * one entry of kind 'gift', which waits for a DM browser's check. Runs only
 * while the current sheet waits for no approval, and tries each gift once per
 * page view.
 */
import { useEffect, useRef } from 'react';
import { giftsToBook } from '../../lib/campaign/inventory';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { giftId, owedGifts } from '../../lib/rules/srd521/gifts';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { localize } from '../../lib/srd/content';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { InventoryLedgerView } from './useInventoryLedger';

export interface GiftBookingInput {
  inventory: InventoryLedgerView | null;
  build: CharacterBuild | null;
  content: RulesContent;
  /** The current sheet counts as it is (`approvalNeed`, or the owner is a DM role) */
  settled: boolean;
  lang: string;
  texts: { booked: string; failed: string };
}

export function useGiftBooking({ inventory, build, content, settled, lang, texts }: GiftBookingInput): void {
  const tried = useRef(new Set<string>());
  const busy = useRef(false);
  useEffect(() => {
    if (!inventory || inventory.actor !== 'owner' || !build || !settled || busy.current) return;
    const owed = owedGifts(resolveBuild(build, content));
    const due = giftsToBook(owed, inventory.gifts).filter((gift) => !tried.current.has(giftId(gift.key, gift.level)));
    if (due.length === 0) return;
    busy.current = true;
    void (async () => {
      try {
        for (const gift of due) {
          tried.current.add(giftId(gift.key, gift.level));
          await inventory.bookGift(gift);
          showToast(formatMessage(texts.booked, { name: localize(gift.name, lang, ['en']) }));
        }
      } catch (err) {
        console.error('[inventory] Booking a gift failed:', err);
        showToast(texts.failed, 'danger');
      } finally {
        busy.current = false;
      }
    })();
  }, [inventory, build, content, settled, lang, texts]);
}
