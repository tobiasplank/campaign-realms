/**
 * Which notices of the inventory a member closed (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 3 and 6). The browser
 * remembers only their ids.
 */
import { useEffect, useState } from 'react';

const CLOSED_KEY = 'realm-replaced-notices';
const CLOSED_MAX = 200;

function closedIds(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(CLOSED_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    // Blocked or damaged storage: the notices show again
    return [];
  }
}

/** `closed` is null until the storage was read; `reopen` takes a closing back */
export function useClosedNotices(): { closed: string[] | null; close: (ids: readonly string[]) => void; reopen: (ids: readonly string[]) => void } {
  const [closed, setClosed] = useState<string[] | null>(null);
  useEffect(() => setClosed(closedIds()), []);
  const store = (next: string[]) => {
    setClosed(next);
    try {
      window.localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
    } catch {
      // Blocked storage: closed for this visit only
    }
  };
  return {
    closed,
    close: (ids) => store([...closedIds(), ...ids].slice(-CLOSED_MAX)),
    reopen: (ids) => store(closedIds().filter((id) => !ids.includes(id))),
  };
}
