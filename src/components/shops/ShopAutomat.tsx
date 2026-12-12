/**
 * Automatic booking of shop requests (phase H, decision of 12.12.: "Weg 2").
 * Mounted on every campaign page of DM roles while the shops module is on.
 * Renders nothing; once the vault is unlocked in this tab it checks open
 * requests on start, on every ledger change signal and every minute, and
 * books or declines them by the rules of the shop.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getTranslations, type Locale } from '../../i18n';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { processShopRequests } from '../../lib/shops';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

interface ShopAutomatProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

const LIVE_TABLES = ['campaign_inventory_entries'] as const;
const INTERVAL_MS = 60_000;

export default function ShopAutomat({ lang, userId, campaignId }: ShopAutomatProps) {
  const t = getTranslations(lang).shops.automat;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [run, setRun] = useState(0);
  const running = useRef(false);
  const again = useRef(false);

  // Only a vault already unlocked in this tab; the automat never asks for it
  useEffect(() => {
    if (identity) return;
    let active = true;
    const check = () =>
      loadIdentityState(userId)
        .then((state) => active && state.state === 'unlocked' && setIdentity(state.identity))
        .catch(() => undefined);
    void check();
    const timer = window.setInterval(check, INTERVAL_MS / 2);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [identity, userId]);

  const trigger = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, LIVE_TABLES, trigger, { enabled: identity !== null, throttleMs: 1500 });
  useEffect(() => {
    if (!identity) return;
    const timer = window.setInterval(trigger, INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [identity, trigger]);

  useEffect(() => {
    if (!identity) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    ensureCampaignKeys(campaignId, identity)
      .then((keys) => processShopRequests(campaignId, keys, identity))
      .then((result) => {
        if (result.booked > 0) showToast(formatMessage(t.booked, { count: result.booked }));
        if (result.declined > 0) showToast(formatMessage(t.declined, { count: result.declined }), 'warning');
      })
      .catch((err) => console.error('[shops] Booking shop requests failed:', err))
      .finally(() => {
        running.current = false;
        if (again.current) {
          again.current = false;
          trigger();
        }
      });
  }, [campaignId, identity, run, t, trigger]);

  return null;
}
