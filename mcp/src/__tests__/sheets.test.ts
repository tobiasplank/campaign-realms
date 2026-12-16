import { describe, expect, it } from 'vitest';
import { appendNote, sheetText } from '../tools/sheets';
import { fighterBuild, srd } from '../../../src/lib/rules/srd521/__tests__/fixtures';
import { deriveCharacterSheet } from '../../../src/lib/rules/srd521/derive';
import { emptyPlayState } from '../../../src/lib/play/state';
import { createRulesLabels } from '../../../src/components/character/labels';
import { loadTranslations } from '../../../src/i18n';

describe('character sheets for the assistant', () => {
  it('describes the derived values, play state and the own notes', async () => {
    const build = fighterBuild();
    const sheet = deriveCharacterSheet(build, srd);
    const labels = createRulesLabels(await loadTranslations('en'), 'en', srd);
    const play = { ...emptyPlayState(), damage: 3, conditions: ['poisoned' as const], notes: 'Owes the miller 5 gp.' };
    const own = { status: 'complete', notes: '', story: null, campaign: null };
    const text = sheetText({ name: 'Brom', classLabel: 'Fighter 1', speciesLabel: 'Human', build, sheet, content: srd, labels, play, own });
    expect(text).toContain('# Brom');
    expect(text).toContain(`Armor Class ${sheet.armorClass.value}; hit points ${sheet.hitPoints.max - 3} of ${sheet.hitPoints.max}`);
    expect(text).toContain('Now: poisoned');
    expect(text).toContain('## Play notes\nOwes the miller 5 gp.');
    expect(text).toContain('in no campaign');
    const shared = sheetText({ name: 'Brom', classLabel: 'Fighter 1', speciesLabel: 'Human', build, sheet, content: srd, labels, play, own: null });
    expect(shared).not.toContain('Play notes');
    expect(shared).not.toContain('Status:');
  });

  it('appends a paragraph and refuses to cut', () => {
    expect(appendNote('', ' First. ', 100)).toBe('First.');
    expect(appendNote('Old.\n', 'New.', 100)).toBe('Old.\n\nNew.');
    expect(appendNote('x'.repeat(95), 'longer text', 100)).toBeNull();
  });
});
