/**
 * PDF text normalization of the SRD import (moved from
 * scripts/verify-srd-content.mjs, audit fix plan WP-22, F-A10-9).
 */
import { describe, expect, it } from 'vitest';
import { joinText, toMarkdown } from '../lib/pdfxml.mjs';

describe('joinText', () => {
  it('removes line-end hyphenation but keeps real hyphens', () => {
    expect(joinText('Mar-', 'tial')).toBe('Martial');
    expect(joinText('Half-', 'Orc')).toBe('Half-Orc');
    expect(joinText('Stich‑', 'und Wucht')).toBe('Stich- und Wucht');
  });
});

describe('toMarkdown', () => {
  it('turns italic and bold runs into Markdown', () => {
    expect(toMarkdown(joinText('<i>Presti-</i>', '<i>digitation</i> cantrips'))).toBe('*Prestidigitation* cantrips');
    expect(toMarkdown('<b>Darkvision.</b> You')).toBe('**Darkvision.** You');
  });
});
