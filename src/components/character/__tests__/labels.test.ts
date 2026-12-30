import { describe, expect, it } from 'vitest';
import { companionLabel, createRulesLabels } from '../labels';
import { srd } from '../../../lib/rules/srd521/__tests__/fixtures';
import { loadTranslations } from '../../../i18n';
import type { CharacterReferences } from '../../../lib/rules/srd521/references';

const ID = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const references: CharacterReferences = { 'lineage-1': { contentId: ID, kind: 'background', name: { en: 'Lantern Keeper' } } };

describe('names of campaign content', () => {
  it('marks campaign options and leaves SRD ones alone', async () => {
    const labels = createRulesLabels(await loadTranslations('de'), 'de', srd);
    expect(labels.origin(`campaign:${ID}@1`)).toBe('Kampagne');
    expect(labels.origin('srd:background:sage')).toBeUndefined();
  });

  it('names locked content by what the sheet remembers, never by its id', async () => {
    const labels = createRulesLabels(await loadTranslations('en'), 'en', srd, references);
    expect(labels.entry('background', `campaign:${ID}@3`)).toBe('Lantern Keeper (not available)');
    const unknown = createRulesLabels(await loadTranslations('en'), 'en', srd).entry('background', `campaign:${ID}@3`);
    expect(unknown).not.toContain(ID);
    expect(unknown).not.toBe('');
  });
});

describe('names of companions', () => {
  it('says the creature once', () => {
    expect(companionLabel('Bruno', 'Mastiff')).toBe('Bruno (Mastiff)');
    expect(companionLabel('Owl', 'Owl')).toBe('Owl');
  });
});
