/**
 * A DM role's browser makes secret reinforcements known when their round is
 * near, and tells everyone of a round another DM role set while they were
 * announced (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 6). It reads the newest state first; several browsers may do it at once,
 * whoever is known already does not join again.
 */
import { useEffect, useRef, useState } from 'react';
import { dueArrivals } from '../../lib/encounters/arrivals';
import type { FightState } from './useFight';

/** Asks again soon at first, then once a minute */
const RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;

export function useArrivals({ isDm, whole, hasDmKey, course, busy, full, sendNewest }: FightState): void {
  /** One at a time, and after a failure not before its time */
  const waits = useRef(false);
  const failures = useRef(0);
  /** What was sent last: sending the same again would change as little as before */
  const told = useRef('');
  const timer = useRef<number | undefined>(undefined);
  const [again, setAgain] = useState(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!isDm || !whole || !hasDmKey || !course || busy !== null || waits.current || dueArrivals(full).length === 0) return;
    waits.current = true;
    let sending = '';
    const due: typeof dueArrivals = (newest) => {
      const events = dueArrivals(newest);
      sending = JSON.stringify(events);
      return events;
    };
    void sendNewest('arrivals', due).then((stored) => {
      const sent = stored && (sending === '' || sending !== told.current);
      if (stored) told.current = sending;
      failures.current = sent ? 0 : failures.current + 1;
      timer.current = window.setTimeout(
        () => {
          waits.current = false;
          setAgain((count) => count + 1);
        },
        sent ? 0 : RETRY_MS[Math.min(failures.current, RETRY_MS.length) - 1],
      );
    });
  }, [isDm, whole, hasDmKey, course, busy, full, again, sendNewest]);
}
