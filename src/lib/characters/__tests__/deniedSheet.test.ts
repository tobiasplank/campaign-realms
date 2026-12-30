import { describe, expect, it } from 'vitest';
import { deniedSheet } from '../deniedSheet';

const player = false;
const dm = true;
const forAll = [{ recipientKind: 'campaign_gm' as const }, { recipientKind: 'campaign' as const }];
const forDms = [{ recipientKind: 'campaign_gm' as const }];

describe('deniedSheet', () => {
  it('tells a sheet the owner keeps from one whose key is missing', () => {
    expect(deniedSheet('missing', undefined, player)).toBe('unshared');
    expect(deniedSheet('locked', [], player)).toBe('unshared');
    expect(deniedSheet('locked', forDms, player)).toBe('unshared');
    expect(deniedSheet('locked', forAll, player)).toBe('key');
  });

  it('never tells DM roles that the sheet is not shared', () => {
    expect(deniedSheet('locked', forDms, dm)).toBe('key');
    expect(deniedSheet('missing', undefined, dm)).toBe('key');
  });

  it('names a damaged sheet', () => {
    expect(deniedSheet('damaged', forAll, player)).toBe('damaged');
    expect(deniedSheet('damaged', forDms, dm)).toBe('damaged');
  });
});
