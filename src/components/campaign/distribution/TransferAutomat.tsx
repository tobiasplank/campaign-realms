/**
 * Checks deposits, gifts and trades of members (audit WP-05c): confirms
 * those whose givers hold what they give, declines the others and leaves
 * those it can't check for a DM role (distribution log). Mounted on every
 * campaign page of DM roles; renders nothing (`useDmAutomat`).
 */
import { getTranslations, type Locale } from '../../../i18n';
import { processTransferChecks } from '../../../lib/campaign/transferChecks';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { useDmAutomat } from '../workspace/useDmAutomat';

interface TransferAutomatProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

const LIVE_TABLES = ['campaign_inventory_entries'] as const;

export default function TransferAutomat({ lang, userId, campaignId }: TransferAutomatProps) {
  const t = getTranslations(lang).distributionHistory.checks;
  useDmAutomat(userId, campaignId, LIVE_TABLES, (keys, identity) =>
    processTransferChecks(campaignId, keys, identity)
      .then((result) => {
        if (result.declined > 0) showToast(formatMessage(t.autoDeclined, { count: result.declined }), 'warning');
      })
      .catch((err: unknown) => console.error('[inventory] Checking transfers failed:', err)),
  );
  return null;
}
