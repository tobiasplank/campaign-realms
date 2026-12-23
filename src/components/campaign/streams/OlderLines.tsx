/**
 * Long streams draw their latest lines first (plan
 * 20261223_audit_2a_fixplan.md, S3): `useLatest` cuts the list,
 * `OlderLines` at its old end adds the next lines when it scrolls into view;
 * its button does the same for the keyboard.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** Lines drawn at first and added each time */
export const LINES_STEP = 50;

/** How many of the latest lines are drawn, how to draw more and how to start over */
export function useLatest() {
  const [limit, setLimit] = useState(LINES_STEP);
  const more = useCallback((lines: number = LINES_STEP) => setLimit((current) => current + lines), []);
  const restart = useCallback(() => setLimit(LINES_STEP), []);
  return { limit, more, restart };
}

export default function OlderLines({ label, onMore }: { label: string; onMore: () => void }) {
  const row = useRef<HTMLLIElement>(null);
  const run = useRef(onMore);
  useEffect(() => {
    run.current = onMore;
  });

  useEffect(() => {
    const element = row.current;
    if (!element) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) run.current();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <li ref={row} className="flex justify-center">
      <button type="button" className="realm-details-link" onClick={onMore}>
        {label}
      </button>
    </li>
  );
}
