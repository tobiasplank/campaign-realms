import { describe, expect, it } from 'vitest';
import type { ChaseOffEvent, EncounterEvent } from '../events';
import { sentEndResult, type SentEnd } from '../pursuitSent';
import type { EncounterState } from '../stateTypes';

const escaped: ChaseOffEvent = { t: 'chaseoff', fates: [{ pid: 'mira', fate: 'escaped' }, { pid: 'tam', fate: 'caught' }] };
const caught: ChaseOffEvent = { t: 'chaseoff', fates: [{ pid: 'mira', fate: 'caught' }] };
const stored = (seq: number, event: ChaseOffEvent, authorId = 'dm'): EncounterEvent => ({ seq, authorId, scope: 'all', createdAt: '2026-12-25T10:00:00Z', event });
/** The first of the stored ends counts, as `endTrack` reads them */
const result = (sent: SentEnd[], ...events: EncounterEvent[]) => {
  const first = events[0];
  const chaseMarks: EncounterState['chaseMarks'] = first ? [{ seq: first.seq, kind: 'end', rounds: 1, runners: [] }] : [];
  return sentEndResult(sent, 5, events, { chaseMarks }, 'dm');
};

describe('the end of a pursuit this window sent', () => {
  it('goes on once its own end was read', () => {
    expect(result([{ event: escaped, after: 'end', seq: 6 }])).toBe('waiting');
    expect(result([{ event: escaped, after: 'end', seq: 6 }], stored(6, escaped))).toEqual({ after: 'end' });
  });
  it('goes on although the answer was lost', () => {
    const turned: ChaseOffEvent = { t: 'chaseoff', fates: [...(escaped.fates ?? [])].reverse() };
    expect(result([{ event: escaped, after: 'loot', seq: null }], stored(6, turned))).toEqual({ after: 'loot' });
    // The second attempt was stored too, the first one counts
    expect(result([{ event: escaped, after: 'end', seq: null }, { event: escaped, after: 'end', seq: 7 }], stored(6, escaped), stored(7, escaped))).toEqual({ after: 'end' });
  });
  it('waits while an end without an answer was never stored', () => {
    expect(result([{ event: escaped, after: 'end', seq: null }])).toBe('waiting');
  });
  it('never ends the encounter over another decision', () => {
    expect(result([{ event: escaped, after: 'end', seq: 7 }], stored(6, caught, 'other'), stored(7, escaped))).toBe('late');
    expect(result([{ event: escaped, after: 'end', seq: null }], stored(6, escaped, 'other'))).toBe('late');
    expect(result([{ event: caught, after: null, seq: null }, { event: escaped, after: 'end', seq: 7 }], stored(6, caught), stored(7, escaped))).toBe('late');
  });
  it('leaves an earlier pursuit out of it', () => {
    expect(result([{ event: escaped, after: 'end', seq: null }], stored(4, escaped))).toBe('waiting');
  });
});
