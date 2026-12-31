import { describe, expect, it } from 'vitest';
import { scrawl, scrawlSeed, scrawlSpoken, seededRandom, throughLines } from '../scrawl';

const PAGE = 'Wir treffen uns in der alten Mühle hinter Eichenfurt.\nBring das Kästchen mit, aber öffne es unter keinen Umständen! Der Schlüssel liegt unter dem dritten Mühlstein.';
const read = (text: string) => scrawl(text, seededRandom(text));

describe('writing that must be deciphered', () => {
  it('loses the same words every time', () => {
    expect(read(PAGE)).toEqual(read(PAGE));
    expect(read(PAGE)).not.toEqual(read(`${PAGE} `.repeat(2)));
  });

  it('loses the same words in a copy, whose hidden passages have new ids', () => {
    const page = (id: string) => `${PAGE} @[veil:${id}] ${PAGE}`;
    const seed = scrawlSeed(page('01a2aace-154a-766c-9364-f6b83dd4e7d8'));
    expect(scrawlSeed(page('01a2aace-154a-766c-9364-f6b83dd4e7d9'))).toBe(seed);
    expect(scrawlSeed(page('x').replace('Mühle', 'Kate'))).not.toBe(seed);
  });

  it('never leaves a whole sentence, whatever the luck', () => {
    for (let index = 0; index < 300; index++) {
      const parts = scrawl('Komm heute Nacht allein zur Mühle', seededRandom(String(index)));
      expect(parts.some((part) => part.kind === 'gone')).toBe(true);
    }
    // Even dice that would keep everything
    expect(scrawl('Komm heute Nacht allein', () => 0.99).filter((part) => part.kind === 'gone')).toHaveLength(1);
  });

  it('holds what is lost nowhere, and says a gap instead', () => {
    const parts = scrawl('Komm heute Nacht allein', () => 0.99);
    expect(JSON.stringify(parts)).not.toContain('allein');
    expect(scrawlSpoken(parts)).toBe('Komm heute Nacht …');
    const spoken = scrawlSpoken(read(PAGE));
    expect(PAGE.split(/\s+/).filter((word) => !spoken.split(/\s+/).includes(word)).length).toBeGreaterThan(5);
  });

  it('keeps enough to guess from: line breaks, small words and no two holes in a row', () => {
    for (let index = 0; index < 100; index++) {
      const parts = scrawl(PAGE, seededRandom(String(index)));
      const spoken = scrawlSpoken(parts);
      expect(spoken).toContain('\n');
      expect(spoken).toMatch(/\bin\b/);
      expect(spoken).not.toMatch(/(^|\s)…\s+…(\s|$)/);
    }
  });

  it('shows strokes through the sheet that say nothing', () => {
    const lines = throughLines(120, seededRandom('a'));
    expect(lines.length).toBeGreaterThan(110);
    expect(lines).toMatch(/^[nmuwvri ]+$/);
    expect(throughLines(0, seededRandom('a'))).toBe('');
  });
});
