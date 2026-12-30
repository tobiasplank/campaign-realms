import { describe, expect, it } from 'vitest';
import { formOf, placeQuery, readPlace, type SettingsPlace } from '../sections';

const PLACES: SettingsPlace[] = [
  { section: null },
  { section: 'general' },
  { section: 'modules', part: null },
  { section: 'modules', part: 'encounters' },
  { section: 'modules', part: 'journal' },
  { section: 'rules', part: 'characters' },
  { section: 'rules', part: 'currencies' },
  { section: 'rules', part: 'wear' },
  { section: 'storage' },
  { section: 'assistant' },
  { section: 'crowns' },
];

describe('places of the campaign settings', () => {
  it('read their own addresses', () => {
    for (const place of PLACES) expect(readPlace(placeQuery(place))).toEqual(place);
  });

  it('fall back where an address names nothing', () => {
    expect(readPlace('?section=dragons')).toEqual({ section: null });
    expect(readPlace('?section=rules&part=dragons')).toEqual({ section: 'rules', part: 'characters' });
    expect(readPlace('?section=modules&part=wear')).toEqual({ section: 'modules', part: null });
    expect(readPlace('?section=storage&part=wear')).toEqual({ section: 'storage' });
  });

  it('share one form except for what saves on its own', () => {
    expect(PLACES.map(formOf)).toEqual(['campaign', 'campaign', 'campaign', 'campaign', 'campaign', 'campaign', 'currencies', 'wear', 'campaign', 'assistant', 'crowns']);
  });
});
