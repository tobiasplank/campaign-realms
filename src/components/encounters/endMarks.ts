/**
 * What was done with the end screen of an encounter (plan
 * 20261215_plan_encounter_gui.md, G7; split from EncounterSummary.tsx, so the
 * pages know it before the screen itself is loaded).
 */
import { useCallback, useState } from 'react';

const MARK_PREFIX = 'realm:encounter-end:';
/** `asked`: a DM role was asked about its open values when the next fight began, once */
type EndMark = 'closed' | 'asked';

export function readMarks(encounterId: string): Set<EndMark> {
  try {
    const value = window.localStorage.getItem(MARK_PREFIX + encounterId) ?? '';
    return new Set(value.split(',').filter((mark): mark is EndMark => mark === 'closed' || mark === 'asked'));
  } catch {
    return new Set();
  }
}

/** Remembers on this device what was done with an encounter's end screen */
export function addEndMark(encounterId: string, mark: EndMark): Set<EndMark> {
  const next = new Set(readMarks(encounterId)).add(mark);
  try {
    window.localStorage.setItem(MARK_PREFIX + encounterId, [...next].join(','));
  } catch (err) {
    console.error('[encounters] Storing the end screen mark failed:', err);
  }
  return next;
}

/**
 * What this browser did with an end screen: closed it. Kept on the device only; the end screen of another
 * encounter starts fresh.
 */
export function useEndMarks(encounterId: string | null) {
  const [marks, setMarks] = useState<{ id: string | null; set: Set<EndMark> }>(() => ({ id: encounterId, set: encounterId ? readMarks(encounterId) : new Set() }));
  const current = marks.id === encounterId ? marks.set : encounterId ? readMarks(encounterId) : new Set<EndMark>();
  if (marks.id !== encounterId) setMarks({ id: encounterId, set: current });
  const add = useCallback(
    (mark: EndMark) => {
      if (encounterId) setMarks({ id: encounterId, set: addEndMark(encounterId, mark) });
    },
    [encounterId],
  );
  return { closed: current.has('closed'), add };
}
