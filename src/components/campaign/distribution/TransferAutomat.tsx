/**
 * Checks deposits, gifts and trades of members (audit WP-05c): confirms
 * those whose givers hold what they give, declines the others and leaves
 * those it can't check for a DM role (distribution log). Gifts of homebrew
 * grants are checked the same way, and their experience points go into the
 * advancement ledger (phase M6, `processXpGifts`) when sheets are approved.
 * Mounted on every campaign page of DM roles; renders nothing (`useDmAutomat`).
 */
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/players';
import { processTransferChecks } from '../../../lib/campaign/transferChecks';
import { processXpGifts } from '../../../lib/campaign/xpGifts';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { useDmAutomat } from '../workspace/useDmAutomat';

interface TransferAutomatProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

/** Keys too: what waited for one can be decided once it arrives */
const LIVE_TABLES = ['campaign_inventory_entries', 'campaign_keys'] as const;
const GIFT_TABLES = ['character_approvals'] as const;

export default function TransferAutomat({ lang, userId, campaignId }: TransferAutomatProps) {
  const t = getTranslations(lang).distributionHistory.checks;
  useDmAutomat(userId, campaignId, LIVE_TABLES, (keys, identity) =>
    processTransferChecks(campaignId, keys, identity)
      .then((result) => {
        const others = result.declined - result.papers - result.sides;
        if (result.papers > 0) showToast(formatMessage(t.autoDeclinedPapers, { count: result.papers }), 'warning');
        if (result.sides > 0) showToast(formatMessage(t.autoDeclinedSides, { count: result.sides }), 'warning');
        if (others > 0) showToast(formatMessage(t.autoDeclined, { count: others }), 'warning');
      })
      .catch((err: unknown) => console.error('[inventory] Checking transfers failed:', err)),
  );
  // Sheets change level or gifts only with a new approval; no timer, it opens every sheet
  useDmAutomat(
    userId,
    campaignId,
    GIFT_TABLES,
    (keys, identity) =>
      processXpGifts(campaignId, keys, identity, { lang, newId: () => uuidV7(), now: () => new Date().toISOString() })
        .then(() => undefined)
        .catch((err: unknown) => console.error('[advancement] Booking XP gifts failed:', err)),
    { repeat: false },
  );
  return null;
}
