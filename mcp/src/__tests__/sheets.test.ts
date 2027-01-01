import { describe, expect, it } from 'vitest';
import { appendNote } from '../tools/sheets';
import { sheetText } from '../sheetText';
import { fighterBuild, loadSrdSources, srd } from '../../../src/lib/rules/srd521/__tests__/fixtures';
import { createRulesContent } from '../../../src/lib/rules/srd521/content';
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
    const own = { status: 'complete', notes: '', campaign: null };
    const text = sheetText({ name: 'Brom', classLabel: 'Fighter 1', speciesLabel: 'Human', build, sheet, content: srd, labels, play, sheetRevision: 1, own });
    expect(text).toContain('# Brom');
    expect(text).toContain(`Hit points ${sheet.hitPoints.max - 3} of ${sheet.hitPoints.max}`);
    expect(text).toContain('Now: poisoned');
    expect(text).toContain('## Play notes\nOwes the miller 5 gp.');
    expect(text).toContain('in no campaign');
    const shared = sheetText({ name: 'Brom', classLabel: 'Fighter 1', speciesLabel: 'Human', build, sheet, content: srd, labels, play, sheetRevision: 1, own: null });
    expect(shared).not.toContain('Play notes');
    expect(shared).not.toContain('Status:');
    expect(shared).not.toContain('Warning:');
    const hidden = sheetText({ name: 'Brom', classLabel: 'Fighter 1', speciesLabel: 'Human', build, sheet, content: srd, labels, play, sheetRevision: 1, own: null, storyHidden: true });
    expect(shared).not.toContain('## Story');
    expect(hidden).toContain('Hintergrund für den DM sichtbar');
    const partial = sheetText({ name: 'Brom', classLabel: 'Fighter 1', speciesLabel: 'Human', build, sheet, content: srd, labels, play, sheetRevision: 1, own: null, missing: ['inventory'] });
    expect(partial).toContain('Warning: The inventory could not be loaded');
  });

  it('names every choice by its slot, open ones included, with coins and spells', async () => {
    const labels = createRulesLabels(await loadTranslations('en'), 'en', srd);
    const first = 'class.skills';
    const open = { ...fighterBuild(), class: 'srd:class:wizard', choices: { 'class.cantrips': ['srd:spell:light'] } };
    const sheet = deriveCharacterSheet(open, srd);
    const text = sheetText({
      name: 'Ila', classLabel: 'Wizard 1', speciesLabel: 'Elf', build: open, sheet, content: srd, labels, play: null, sheetRevision: 1, own: null,
      holdings: { items: [{ ref: 'srd:item:torch', quantity: 5 }, { name: 'Torn map', quantity: 1 }], coins: { 'srd:gp': 12 } },
    });
    expect(text).toContain(`- ${first} (`);
    expect(text).toMatch(new RegExp(`- ${first.replaceAll('.', '\\.')} .*nothing chosen; \\d+ of \\d+ still open`));
    expect(text).toContain('5x Torch [srd:item:torch]');
    expect(text).toContain('1x Torn map (free text)');
    expect(text).toContain('Coins: 12 gp');
    expect(text).toContain('## Spells');
    expect(text).toContain('[srd:spell:');
  });

  it('says when a spell of the spellbook is not prepared, also beside an item that casts it', async () => {
    const labels = createRulesLabels(await loadTranslations('en'), 'en', srd);
    const wand = 'srd:item:wand-of-magic-missiles';
    const build = { ...fighterBuild(), class: 'srd:class:wizard', choices: { 'class.spellbook': ['srd:spell:magic-missile', 'srd:spell:shield'], 'class.spells': ['srd:spell:shield'] } };
    const sheet = { ...deriveCharacterSheet(build, srd), carried: [{ item: wand, quantity: 1 }] };
    const play = { ...emptyPlayState(), equipped: { mainHand: { ref: wand } } };
    const lines = sheetText({ name: 'Ila', classLabel: 'Wizard 1', speciesLabel: 'Human', build, sheet, content: srd, labels, play, sheetRevision: 1, own: null }).split('\n');
    const missile = lines.find((line) => line.startsWith('- Level 1') && line.includes('magic-missile'));
    expect(missile).toContain('Wand of Magic Missiles');
    expect(missile).toContain('; not prepared');
    expect(lines.find((line) => line.startsWith('- Level 1') && line.includes('spell:shield]'))).not.toContain('not prepared');
  });

  it('names the version of campaign content whose values it shows (FB-17)', async () => {
    const id = '0190f5f4-1c2b-7cde-8f00-0123456789ab';
    const soldier = srd.get('background', 'soldier')!;
    const dagger = srd.get('item', 'dagger')!;
    const blade = '0190f5f4-1c2b-7cde-8f00-0123456789ac';
    const content = createRulesContent([
      ...loadSrdSources(),
      { kind: 'background', ref: `campaign:${id}@3`, name: { en: 'Lamplighter' }, data: soldier.data },
      { kind: 'item', ref: `campaign:${blade}@2`, name: { en: 'Ash Blade' }, data: dagger.data },
    ]);
    const labels = createRulesLabels(await loadTranslations('en'), 'en', content);
    const build = { ...fighterBuild(), background: `campaign:${id}@2` };
    const text = sheetText({ name: 'Brom', classLabel: 'Fighter 1', speciesLabel: 'Human', build, sheet: deriveCharacterSheet(build, content), content, labels, play: null, sheetRevision: 1, own: null, holdings: { items: [{ ref: `campaign:${blade}@1`, quantity: 1 }], coins: {} } });
    expect(text).toContain(`- Background: Lamplighter [campaign:${id}@3]`);
    expect(text).toContain(`1x Ash Blade [campaign:${blade}@2]`);
    expect(text).not.toContain(`${id}@2`);
  });

  it('says when scores are final values', async () => {
    const labels = createRulesLabels(await loadTranslations('en'), 'en', srd);
    const build = fighterBuild();
    const final = { ...build, backgroundBonus: {}, abilities: { method: 'manual' as const, base: { ...build.abilities!.base, str: 20 }, final: true as const } };
    const text = sheetText({ name: 'Brom', classLabel: 'Fighter 1', speciesLabel: 'Human', build: final, sheet: deriveCharacterSheet(final, srd), content: srd, labels, play: null, sheetRevision: 1, own: null });
    expect(text).toContain('final scores');
    expect(text).toContain('(str) 20 = base 20;');
  });

  it('appends a paragraph and refuses to cut', () => {
    expect(appendNote('', ' First. ', 100)).toBe('First.');
    expect(appendNote('Old.\n', 'New.', 100)).toBe('Old.\n\nNew.');
    expect(appendNote('x'.repeat(95), 'longer text', 100)).toBeNull();
  });
});
