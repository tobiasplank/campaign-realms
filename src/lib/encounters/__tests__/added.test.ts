/** Adding waits until the loaded fight holds what was added before */
import { describe, expect, it } from 'vitest';
import { awaitsAdded } from '../added';
import type { LoadedEncounter } from '../client';

const loaded = (id: string | null, ...seqs: number[]) =>
  ({ encounter: id === null ? null : { id }, events: seqs.map((seq) => ({ seq })) }) as unknown as LoadedEncounter;

describe('awaitsAdded', () => {
  const added = { encounterId: 'a', seq: 7 };

  it('waits while the loaded fight ends before the last event', () => {
    expect(awaitsAdded(loaded('a', 1, 2, 6), added)).toBe(true);
    expect(awaitsAdded(loaded('a'), added)).toBe(true);
  });

  it('goes on once the event is there, also with later ones', () => {
    expect(awaitsAdded(loaded('a', 1, 6, 7), added)).toBe(false);
    expect(awaitsAdded(loaded('a', 1, 6, 9), added)).toBe(false);
  });

  it('never waits for another fight, none, or when nothing was added', () => {
    expect(awaitsAdded(loaded('b', 1), added)).toBe(false);
    expect(awaitsAdded(loaded(null), added)).toBe(false);
    expect(awaitsAdded(null, added)).toBe(false);
    expect(awaitsAdded(loaded('a', 1), null)).toBe(false);
  });
});
