/**
 * React hook for change signals: calls `onChange` (throttled) when one of
 * `tables` changes in the campaign or for the signed-in user, and after a
 * reconnect. Callers reload through the API; signals carry no data.
 */
import { useEffect, useRef } from 'react';
import { subscribeRealtime } from './client';
import type { ChangeSignal, RealtimeTable } from './signal';

export function useRealtime(
  campaignId: string | null,
  tables: readonly RealtimeTable[],
  onChange: (signals: ChangeSignal[]) => void,
  options: { throttleMs?: number; enabled?: boolean } = {}
): void {
  const { throttleMs = 800, enabled = true } = options;
  const callback = useRef(onChange);
  callback.current = onChange;
  const tableKey = tables.join(',');

  useEffect(() => {
    if (!enabled) return;
    let timer: number | null = null;
    let pending: ChangeSignal[] = [];
    const flush = () => {
      timer = null;
      const signals = pending;
      pending = [];
      callback.current(signals);
    };
    const unsubscribe = subscribeRealtime(campaignId, {
      tables: tableKey.split(',') as RealtimeTable[],
      onChange: (signal) => {
        if (signal) pending.push(signal);
        if (timer === null) timer = window.setTimeout(flush, throttleMs);
      },
    });
    return () => {
      unsubscribe();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [campaignId, tableKey, throttleMs, enabled]);
}
