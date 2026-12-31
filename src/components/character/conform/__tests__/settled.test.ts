import { describe, expect, it } from 'vitest';
import { loadTranslations } from '../../../../i18n';
import { deriveCharacterSheet } from '../../../../lib/rules/srd521/derive';
import { fighterBuild, srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import { createRulesLabels } from '../../labels';
import { sheetDifferences } from '../../proposalText';
import { settledDifferences } from '../settled';

describe('settledDifferences', () => {
  it('names only what the open scores leave as it is', async () => {
    const dictionary = await loadTranslations('en');
    const labels = createRulesLabels(dictionary, 'en', srd);
    const before = { ...fighterBuild(), level: 5 };
    const after = { ...before, level: 3 };
    const differences = (sheet: ReturnType<typeof deriveCharacterSheet>) => sheetDifferences(deriveCharacterSheet(before, srd), sheet, labels, dictionary);
    const fields = dictionary.proposals.fields;
    expect(differences(deriveCharacterSheet(after, srd)).map(({ label }) => label)).toContain(fields.hitPoints);
    const settled = settledDifferences(after, srd, differences).map(({ label }) => label);
    expect(settled).toContain(fields.level);
    expect(settled).not.toContain(fields.hitPoints);
  });
});
