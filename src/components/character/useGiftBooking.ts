/**
 * Books gifts of homebrew grants in the owner's browser (plan
 * documentation/20261215_plan_homebrew_mechanics_and_reserve.md, phase M6):
 * every gift the approved build owes and the ledger doesn't hold yet becomes
 * one entry of kind 'gift', which waits for a DM browser's check. Runs only
 * while the current sheet is approved (or the owner is a DM role, whose
 * characters need no approval), and tries each gift once per page view.
 */
import { useEffect, useRef } from 'react';
import { giftsToBook } from '../../lib/campaign/inventory';
import { approvalState } from '../../lib/characters/sharing';
import type { ApprovalRecord } from '../../lib/characters/wire';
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
  /** The opened sheet, to compare with the newest approval */
  sheetPlaintext: Uint8Array | null;
  target: { characterId: string; campaignId: string; ruleset: string; ownerId: string; approvals: ApprovalRecord[] } | null;
  ownerIsDm: boolean;
  lang: string;
  texts: { booked: string; failed: string };
}

export function useGiftBooking({ inventory, build, content, sheetPlaintext, target, ownerIsDm, lang, texts }: GiftBookingInput): void {
  const tried = useRef(new Set<string>());
  const busy = useRef(false);
  useEffect(() => {
    if (!inventory || inventory.actor !== 'owner' || !build || !sheetPlaintext || !target || busy.current) return;
    const owed = owedGifts(resolveBuild(build, content));
    const due = giftsToBook(owed, inventory.gifts).filter((gift) => !tried.current.has(giftId(gift.key, gift.level)));
    if (due.length === 0) return;
    busy.current = true;
    void (async () => {
      try {
        if (!ownerIsDm && (await approvalState(target, sheetPlaintext)).kind !== 'approved') return;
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
  }, [inventory, build, content, sheetPlaintext, target, ownerIsDm, lang, texts]);
}
