import { describe, expect, it } from 'vitest';
import type { EncounterEvent, PublicEvent } from '../events';
import { missedChanges } from '../healthFollow';

const at = (seq: number, event: PublicEvent): EncounterEvent => ({ seq, authorId: 'dm', scope: 'all', createdAt: '2026-12-25T10:00:00Z', event });
const ran = { key: '10:tam', pid: 'tam', seq: 10 };

describe('the description of a creature after damage that counted at once', () => {
  it('is missing when nothing came after the change', () => {
    expect(missedChanges([ran], [], [])).toEqual([ran]);
    expect(missedChanges([ran], [at(9, { t: 'health', pid: 'tam', state: 'scratched' })], [9])).toEqual([ran]);
    expect(missedChanges([ran], [at(11, { t: 'health', pid: 'a', state: 'scratched' })], [11])).toEqual([ran]);
  });

  it('stands once a DM role sent or chose one afterwards', () => {
    const later = [at(11, { t: 'health', pid: 'tam', state: 'unhurt' })];
    expect(missedChanges([ran], later, [11])).toEqual([]);
    // One that doesn't count, from a member without the right
    expect(missedChanges([ran], later, [])).toEqual([ran]);
  });
});
