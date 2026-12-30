/**
 * Shared loop of the DM automats (shop booking, quest acceptances, transfer
 * checks, audience reconciliation; phases H and Q2, audit WP-05c and WP-15).
 * Runs only once the vault is unlocked in this tab (it never asks for it),
 * then on start, on every change signal of the given tables and, in case a
 * signal got lost, every ten minutes (unless `repeat` is false); one run at a time, with one more run
 * queued when a signal arrives meanwhile.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { RealtimeTable } from '../../../lib/realtime/signal';

const UNLOCK_CHECK_MS = 30_000;
const REPEAT_MS = 600_000;

export function useDmAutomat(
  userId: string,
  campaignId: string,
  tables: readonly RealtimeTable[],
  /** `first`: nothing was heard yet since the page was made */
  work: (keys: CampaignKeys, identity: Identity, first: boolean) => Promise<void>,
  { repeat = true, throttleMs = 1500, catchUp = false }: { repeat?: boolean; throttleMs?: number; /** As in `useRealtime` */ catchUp?: boolean | 'always' } = {},
): void {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [run, setRun] = useState(0);
  const running = useRef(false);
  const again = useRef(false);
  const workRef = useRef(work);
  workRef.current = work;

  useEffect(() => {
    if (identity) return;
    let active = true;
    const check = () =>
      loadIdentityState(userId)
        .then((state) => active && state.state === 'unlocked' && setIdentity(state.identity))
        .catch(() => undefined);
    void check();
    const timer = window.setInterval(check, UNLOCK_CHECK_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [identity, userId]);

  const trigger = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, tables, trigger, { enabled: identity !== null, throttleMs, catchUp });
  useEffect(() => {
    if (!identity || !repeat) return;
    const timer = window.setInterval(trigger, REPEAT_MS);
    return () => window.clearInterval(timer);
  }, [identity, repeat, trigger]);

  useEffect(() => {
    if (!identity) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    ensureCampaignKeys(campaignId, identity)
      .then((keys) => workRef.current(keys, identity, run === 0))
      .catch((err: unknown) => console.error('[automat] Opening the campaign keys failed:', err))
      .finally(() => {
        running.current = false;
        if (again.current) {
          again.current = false;
          trigger();
        }
      });
  }, [campaignId, identity, run, trigger]);
}
