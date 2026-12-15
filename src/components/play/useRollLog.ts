/** Subscribes an island to the device-local roll log of a user (src/lib/play/rollLog.ts) */
import { useSyncExternalStore } from 'react';
import { EMPTY_ROLL_LOG, readRollLog, subscribeRollLog, type RollEntry } from '../../lib/play/rollLog';

export function useRollLog(userId: string): RollEntry[] {
  return useSyncExternalStore(subscribeRollLog, () => readRollLog(userId), () => EMPTY_ROLL_LOG);
}
