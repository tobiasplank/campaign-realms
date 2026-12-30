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
  options: {
    throttleMs?: number;
    enabled?: boolean;
    /**
     * Also when the stream opens only after subscribing: for callers that load at once and would miss what changes
     * until then. `always`: also when it was open already, for callers that start from what the page was made with
     */
    catchUp?: boolean | 'always';
  } = {}
): void {
  const { throttleMs = 800, enabled = true, catchUp = false } = options;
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
    const soon = () => {
      if (timer === null) timer = window.setTimeout(flush, throttleMs);
    };
    // An open stream says so while subscribing: who loads from now on missed nothing
    let subscribing = true;
    const unsubscribe = subscribeRealtime(campaignId, {
      tables: tableKey.split(',') as RealtimeTable[],
      onChange: (signal) => {
        if (signal) pending.push(signal);
        soon();
      },
      onOpen: () => {
        if (catchUp === 'always' || (catchUp && !subscribing)) soon();
      },
    });
    subscribing = false;
    return () => {
      unsubscribe();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [campaignId, tableKey, throttleMs, enabled, catchUp]);
}
