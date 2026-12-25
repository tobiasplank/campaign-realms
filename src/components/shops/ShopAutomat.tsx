/**
 * Automatic booking of shop requests (phase H, decision of 12.12.: "Weg 2").
 * Mounted on every campaign page of DM roles while the shops module is on.
 * Renders nothing; once the vault is unlocked in this tab it checks open
 * requests on start, on every ledger change signal and every ten minutes, and
 * books or declines them by the rules of the shop (`useDmAutomat`).
 */
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/shops';
import { processShopRequests } from '../../lib/shops';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { useDmAutomat } from '../campaign/workspace/useDmAutomat';

interface ShopAutomatProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

/** Keys too: what waited for one can be decided once it arrives */
const LIVE_TABLES = ['campaign_inventory_entries', 'campaign_keys'] as const;

export default function ShopAutomat({ lang, userId, campaignId }: ShopAutomatProps) {
  const t = getTranslations(lang).shops.automat;
  useDmAutomat(userId, campaignId, LIVE_TABLES, (keys, identity) =>
    processShopRequests(campaignId, keys, identity)
      .then((result) => {
        if (result.booked > 0) showToast(formatMessage(t.booked, { count: result.booked }));
        if (result.declined > 0) showToast(formatMessage(t.declined, { count: result.declined }), 'warning');
      })
      .catch((err: unknown) => console.error('[shops] Booking shop requests failed:', err)),
  );
  return null;
}
