import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getTranslations } from '../../../i18n';
import { parsePremade, type PremadeRow } from '../../../lib/premade/premade';
import { srd } from '../../../lib/rules/srd521/__tests__/fixtures';
import { copySpell, spellbookClasses } from '../../../lib/rules/srd521/spellbook';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import type { CharacterSheetSection } from '../../../lib/rules/srd521/parse';
import { createRulesLabels } from '../labels';
import { sheetReport } from '../logReport';

const premades = JSON.parse(readFileSync(new URL('../../../data/premade/characters.json', import.meta.url), 'utf8')) as PremadeRow[];
const build = parsePremade(premades.find((row) => row.slug === 'elf-wizard')!)!.build;
const dictionary = getTranslations('en');
const labels = createRulesLabels(dictionary, 'en', srd);
const sheet = (value: typeof build): CharacterSheetSection => ({ version: 1, build: value, notes: '' }) as CharacterSheetSection;
const conform = { abilityMethods: [], multiclass: false, homebrew: false, maxLevel: null };

describe('sheet report', () => {
  it('names a copied spell and stays a warning', () => {
    const entry = spellbookClasses(resolveBuild(build, srd))[0];
    const spell = entry.candidates[0];
    const after = copySpell(build, srd, entry.prefix, spell)!;
    const { severity, details } = sheetReport({ characterName: 'Elowen', before: sheet(build), after: sheet(after), content: srd, labels, dictionary, options: { maxLevel: after.level }, conform, allowed: [] });
    expect(severity).toBe('warning');
    expect(details.character).toBe('Elowen');
    expect(details.changes).toEqual([{ slot: expect.any(String), added: [labels.entry('spell', spell)], removed: [] }]);
    expect(details.issues).toBeUndefined();
  });

  it('raises conflicts with the campaign rules to an error', () => {
    const after = { ...build, level: build.level + 1, multiclass: [{ class: 'srd:class:fighter', level: 1 }] };
    const { severity, details } = sheetReport({ characterName: null, before: sheet(build), after: sheet(after), content: srd, labels, dictionary, options: { maxLevel: after.level }, conform, allowed: [] });
    expect(severity).toBe('error');
    expect(details.issues?.[0]).toBe(dictionary.campaignLogs.issues.ruleConflict);
    expect(details.level).toEqual({ from: build.level, to: build.level + 1 });
    expect(details.changes?.find((change) => change.slot === dictionary.campaignLogs.fields.multiclass)?.added).toEqual([labels.entry('class', 'srd:class:fighter')]);
  });
});
