/** The time as the session clock and bar show it: moves on whenever one of their minutes does, and at the planned end exactly */
import { useEffect, useState } from 'react';
import { nextClockChange } from '../../../lib/campaign/sessionTimer';

export function useSessionNow(startedAt: string, plannedEndAt: string | null): number {
  const start = Date.parse(startedAt);
  const end = plannedEndAt ? Date.parse(plannedEndAt) : undefined;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), nextClockChange(start, now, end));
    return () => window.clearTimeout(timer);
  }, [start, end, now]);
  // Another plan counts from now on
  useEffect(() => setNow(Date.now()), [end]);
  // Timers of a hidden tab or a sleeping device come late
  useEffect(() => {
    const seen = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
  return now;
}
