import { describe, expect, it } from 'vitest';
import { closedSheet } from '../closedSheet';

const player = { own: false, isDm: false };
const dm = { own: false, isDm: true };
const forAll = [{ recipientKind: 'campaign_gm' as const }, { recipientKind: 'campaign' as const }];
const forDms = [{ recipientKind: 'campaign_gm' as const }];

describe('closedSheet', () => {
  it('sends the owner to their own page, whatever the reason', () => {
    expect(closedSheet('missing', undefined, { own: true, isDm: false })).toBe('own');
    expect(closedSheet('locked', forDms, { own: true, isDm: true })).toBe('own');
    expect(closedSheet('damaged', forAll, { own: true, isDm: false })).toBe('own');
  });

  it('tells a sheet the owner keeps from one whose key is missing', () => {
    expect(closedSheet('missing', undefined, player)).toBe('unshared');
    expect(closedSheet('locked', [], player)).toBe('unshared');
    expect(closedSheet('locked', forDms, player)).toBe('unshared');
    expect(closedSheet('locked', forAll, player)).toBe('key');
  });

  it('never tells DM roles that the sheet is not shared', () => {
    expect(closedSheet('locked', forDms, dm)).toBe('key');
    expect(closedSheet('missing', undefined, dm)).toBe('key');
  });

  it('names a damaged sheet', () => {
    expect(closedSheet('damaged', forAll, player)).toBe('damaged');
    expect(closedSheet('damaged', forDms, dm)).toBe('damaged');
  });
});
