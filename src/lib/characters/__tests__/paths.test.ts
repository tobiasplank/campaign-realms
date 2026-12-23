/** Links to the sheets of a campaign's characters (FB-12) */
import { describe, expect, it } from 'vitest';
import { sheetHrefs } from '../paths';

describe('sheetHrefs', () => {
  const records = [
    { id: 'a', publicId: 'AAAAAAAAAA', owner: { id: 'me' } },
    { id: 'b', publicId: 'BBBBBBBBBB', owner: { id: 'other' } },
  ];

  it('opens the own sheet for own characters and the campaign view for others', () => {
    const hrefs = sheetHrefs(records, 'me', 'CCCCCCCCCC');
    expect(hrefs.get('a')).toBe('/characters/AAAAAAAAAA');
    expect(hrefs.get('b')).toBe('/campaigns/CCCCCCCCCC/characters/BBBBBBBBBB');
  });

  it('knows no link for anyone else', () => {
    expect(sheetHrefs(records, 'me', 'CCCCCCCCCC').get('c')).toBeUndefined();
  });
});
