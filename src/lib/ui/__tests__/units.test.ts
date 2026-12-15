// Measures in the reader's language (audit WP-19, F-A6-4)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMeasure, formatUnits, inUnits, parseUnitSystem, unitSystemFor } from '../units';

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

describe('campaign unit systems', () => {
  const page = (units: string | undefined, lang: string) => vi.stubGlobal('document', { documentElement: { lang, dataset: units ? { units } : {} } });
  afterEach(() => vi.unstubAllGlobals());

  it('writes the unit word of the language and system', () => {
    expect(formatMeasure(30, 'foot', 'en')).toBe('30 ft.');
    expect(formatMeasure(30, 'foot', 'de')).toBe('9 m');
    expect(formatMeasure(2, 'gallon', 'de')).toBe('8 l');
  });

  it("follows the campaign's choice over the language", () => {
    page('metric', 'en');
    expect(unitSystemFor()).toBe('metric');
    expect(formatMeasure(30, 'foot')).toBe('9 m');
    expect(formatMeasure(10, 'pound')).toBe('5 kg');
    page('imperial', 'de');
    expect(formatMeasure(30, 'foot')).toBe('30 Fuß');
    expect(formatMeasure(2.5, 'pound')).toBe('2,5 Pfd.');
  });

  it('ignores unknown values on the page', () => {
    page('cubits', 'de');
    expect(unitSystemFor()).toBe('metric');
    expect(parseUnitSystem('cubits')).toBeUndefined();
  });
});
