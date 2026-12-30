import { describe, expect, it } from 'vitest';
import { veilToken } from '../../textFragments/fragment';
import { rowText } from '../rowText';

const A = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';

describe('rowText', () => {
  it('shows the hint of a passage this reader may not read, or nothing, never the bare mark', () => {
    expect(rowText({ text: `We slept. ${veilToken(A)}`, veils: { [A]: 'A shadow' } }, undefined, 'Hidden')).toContain('A shadow');
    const bare = rowText({ text: `We slept. ${veilToken(A)}` }, [], 'Hidden');
    expect(bare.trim()).toBe('We slept.');
  });
});
