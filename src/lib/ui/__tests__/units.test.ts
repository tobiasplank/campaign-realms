// Measures in the reader's language (audit WP-19, F-A6-4)
import { describe, expect, it } from 'vitest';
import { formatUnits, inUnits } from '../units';

describe('units', () => {
  it('keeps SRD units in English', () => {
    expect(inUnits(30, 'foot', 'en')).toBe(30);
    expect(inUnits(150, 'pound', 'en')).toBe(150);
  });

  it('converts to the German SRD metric values', () => {
    expect(inUnits(30, 'foot', 'de')).toBe(9);
    expect(inUnits(5, 'foot', 'de')).toBe(1.5);
    expect(inUnits(2, 'pound', 'de')).toBe(1);
    expect(inUnits(1, 'pint', 'de')).toBe(0.5);
    expect(inUnits(1, 'gallon', 'de')).toBe(4);
    expect(formatUnits(5, 'foot', 'de')).toBe('1,5');
  });
});
