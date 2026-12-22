import { describe, expect, it } from 'vitest';
import { baseForScores, planInventory, planSheet } from '../characterChange';
import { isEmptyPlan, planCode, planText, planUpdate, proposalItems, updateRequest } from '../tools/characterUpdate';
import type { LoadedCharacter } from '../characterSource';
import { fighterBuild, ref, srd } from '../../../src/lib/rules/srd521/__tests__/fixtures';
import { resolveBuild } from '../../../src/lib/rules/srd521/choices';
import { deriveCharacterSheet } from '../../../src/lib/rules/srd521/derive';
import { applyChange, parseDmProposal, PROPOSAL_VERSION } from '../../../src/lib/rules/srd521/proposals';
import { emptyPlayState } from '../../../src/lib/play/state';
import { defaultCurrencyBook } from '../../../src/lib/campaign/currency';
import { defaultConditionSettings } from '../../../src/lib/items/conditions';
import { changeTitle, proposalSteps } from '../../../src/components/character/proposalText';
import { createRulesLabels } from '../../../src/components/character/labels';
import { loadTranslations } from '../../../src/i18n';
import type { CharacterStorySection } from '../../../src/lib/rules/srd521/parse';

const en = await loadTranslations('en');
const de = await loadTranslations('de');
const labels = [createRulesLabels(en, 'en', srd), createRulesLabels(de, 'de', srd)];
const words = { dictionary: en, labels: labels[0] };
const build = fighterBuild();
const story: CharacterStorySection = { version: 1, fields: { appearance: '', personality: '', ideals: 'Old ideal.', bonds: '', flaws: '', backstory: '', secrets: '' } };
const plan = (request: Parameters<typeof planSheet>[2]) => planSheet(build, srd, request, labels, story);

function loaded(over: Partial<LoadedCharacter> = {}): LoadedCharacter {
  const sheet = deriveCharacterSheet(build, srd);
  return {
    id: 'c1', publicId: 'p1', own: null, ownerId: 'u1', status: 'complete', campaign: null,
    card: { version: 1, name: 'Brom', portrait: null, classLabel: 'Fighter', speciesLabel: 'Human', level: 1 },
    section: { version: 1, build, notes: '' }, story, play: emptyPlayState(), playKey: { key: new Uint8Array(32), keyVersion: 1 },
    sheet, content: srd, labels: labels[0], ledger: null, holdings: null, rules: null, standing: null, approval: null, proposal: null, missing: [], ...over,
  };
}

describe('character_update arguments', () => {
  it('reads strictly', () => {
    expect(updateRequest({ xp: 230, coins: { gp: 5 }, items: [{ item: 'Torch', quantity: -2 }] })).toMatchObject({ xp: 230, hp: null, coins: { 'srd:gp': 5 }, items: [{ item: 'Torch', quantity: -2 }] });
    expect(() => updateRequest({ abilities: { str: 31 } })).toThrow();
    expect(() => updateRequest({ abilities: { luck: 3 } })).toThrow();
    expect(() => updateRequest({ abilities: { str: 15 }, backgroundBonus: { str: 2, con: 1 } })).toThrow(/either/);
    expect(() => updateRequest({ coins: { gp: -1 } })).toThrow();
    expect(() => updateRequest({ coins: { doubloon: 1 } })).toThrow();
    expect(() => updateRequest({ items: [{ item: 'Torch', quantity: 0 }] })).toThrow();
    expect(() => updateRequest({ items: [{ item: 'Torch', quantity: 1, price: 2 }] })).toThrow();
    expect(() => updateRequest({ choices: { 'class.skills': 'stealth' } })).toThrow();
    expect(() => updateRequest({ story: { notes: 'x' } })).toThrow();
  });
});

describe('planned sheet changes', () => {
  it('reaches final scores and keeps the ones left out', () => {
    const before = deriveCharacterSheet(build, srd).abilities;
    const result = plan({ abilities: { str: 20, cha: 17 } });
    expect(result.changes.map((change) => change.kind)).toEqual(['abilities']);
    const after = deriveCharacterSheet(result.after, srd).abilities;
    expect(after.str.score).toBe(20);
    expect(after.cha.score).toBe(17);
    expect(after.dex.score).toBe(before.dex.score);
    expect(result.after.abilities).toMatchObject({ method: 'manual', final: true });
  });

  it('takes what feats add off the typed base', () => {
    const level4 = { ...build, level: 4 };
    const feat = resolveBuild(level4, srd).slots.find((slot) => slot.kind === 'feat' && slot.options?.includes(ref('feat', 'ability-score-improvement')));
    if (!feat) throw new Error('No feat at level 4');
    const improved = { ...level4, choices: { ...level4.choices, [feat.id]: [ref('feat', 'ability-score-improvement')] } };
    const points = resolveBuild(improved, srd).slots.find((slot) => slot.kind === 'ability-increase');
    if (!points) throw new Error('The feat opens no ability points');
    const wanted = { str: 18, dex: 14, con: 14, int: 10, wis: 12, cha: 8 };
    const raised = { ...improved, choices: { ...improved.choices, [points.id]: Array<string>(points.count).fill('str') } };
    const base = baseForScores(raised, srd, wanted);
    expect(base.str).toBe(18 - points.count);
    expect(deriveCharacterSheet(applyChange(raised, { kind: 'abilities', base }), srd).abilities.str.score).toBe(18);
  });

  it('finds picks by value or name in both languages and skips what is chosen already', () => {
    const german = labels[1].skill('history');
    const english = plan({ choices: { 'class.skills': ['History', 'perception'] } });
    expect(english.changes).toEqual([{ kind: 'choice', slotId: 'class.skills', picks: ['history', 'perception'] }]);
    expect(plan({ choices: { 'class.skills': [german, 'perception'] } }).changes).toEqual(english.changes);
    expect(plan({ choices: { 'class.skills': [...(build.choices['class.skills'] ?? [])].reverse() } }).changes).toEqual([]);
    expect(() => plan({ choices: { 'class.skills': ['Flying'] } })).toThrow(/Options:/);
    expect(() => plan({ choices: { 'class.skills': ['history', 'perception', 'athletics', 'insight'] } })).toThrow(/takes/);
    expect(() => plan({ choices: { 'class.nothing': ['history'] } })).toThrow(/Unknown choices/);
  });

  it('changes the species, resolves choices it opens and lists the open ones', () => {
    const elf = plan({ species: 'Elf' });
    expect(elf.changes).toEqual([{ kind: 'field', field: 'species', to: ref('species', 'elf'), reset: true }]);
    const opened = elf.open.find((slot) => slot.id.startsWith('species.') && slot.options?.length);
    if (!opened?.options) throw new Error('The elf opens no choice');
    const chosen = plan({ species: 'elf', choices: { [opened.id]: [opened.options[0]] } });
    expect(chosen.changes[1]).toEqual({ kind: 'choice', slotId: opened.id, picks: [opened.options[0]] });
    expect(chosen.open.some((slot) => slot.id === opened.id)).toBe(false);
    expect(() => plan({ species: 'Beholder' })).toThrow(/character_options/);
  });

  it('proposes only story texts that differ', () => {
    expect(plan({ story: { ideals: 'Old ideal.' } }).changes).toEqual([]);
    expect(plan({ story: { ideals: 'New ideal.' } }).changes).toEqual([{ kind: 'story', field: 'ideals', text: 'New ideal.' }]);
  });
});

describe('planned inventory changes', () => {
  const holdings = { coins: { 'srd:gp': 10, 'srd:sp': 3 }, items: [{ ref: 'srd:item:torch', quantity: 3, condition: 'good' }, { ref: 'srd:item:torch', quantity: 1, condition: 'worn' }, { name: 'Torn map', quantity: 1 }] };

  it('turns totals into differences and takes from every line of an item', () => {
    const result = planInventory(holdings, srd, { 'srd:gp': 25 }, [{ item: 'Torch', quantity: -4 }, { item: 'torn MAP', quantity: -1 }, { item: 'Rope', quantity: 2 }], 'good');
    expect(result.coins).toEqual({ 'srd:gp': 15 });
    expect(result.items).toEqual([
      { ref: 'srd:item:torch', quantity: -3, condition: 'good' },
      { ref: 'srd:item:torch', quantity: -1, condition: 'worn' },
      { name: 'Torn map', quantity: -1 },
      { ref: 'srd:item:rope', quantity: 2, condition: 'good' },
    ]);
    expect(result.steps[0]).toMatchObject({ before: 4, after: 0 });
  });

  it('takes nothing that is not there and asks before it writes free text', () => {
    expect(() => planInventory(holdings, srd, {}, [{ item: 'Torch', quantity: -5 }], null)).toThrow(/has 4/);
    expect(() => planInventory(holdings, srd, {}, [{ item: 'Moon cheese', quantity: 1 }], null)).toThrow(/freeText/);
    expect(planInventory(holdings, srd, {}, [{ item: 'Moon cheese', quantity: 1, freeText: true }], null).items).toEqual([{ name: 'Moon cheese', quantity: 1 }]);
    expect(() => planInventory(holdings, srd, {}, [{ item: 'Torch', quantity: 1 }, { item: 'torch', quantity: 1 }], null)).toThrow(/twice/);
  });
});

describe('the whole plan', () => {
  it('shows old and new values and names a code that changes with them', () => {
    const character = loaded();
    const result = planUpdate(character, updateRequest({ abilities: { str: 20 }, hp: 3, story: { ideals: 'New ideal.' }, message: 'From the paper sheet' }), labels);
    const text = planText(result, character, words);
    expect(text).toContain('after: Final ability scores: ');
    expect(text).toMatch(/Str(ength)?: \d+ -> 20/i);
    expect(text).toContain('before: Old ideal.');
    expect(text).toMatch(/Hit points now: \d+ -> 3/);
    const code = planCode('c1', result);
    expect(planCode('c1', planUpdate(character, updateRequest({ abilities: { str: 20 }, hp: 3, story: { ideals: 'New ideal.' }, message: 'From the paper sheet' }), labels))).toBe(code);
    expect(planCode('c2', result)).not.toBe(code);
    expect(planCode('c1', { ...result, hp: { from: 3, to: 3 } })).not.toBe(code);
  });

  it('writes a proposal its readers can parse, with titles', () => {
    const sheetPlan = plan({ species: 'elf', abilities: { str: 18 }, story: { flaws: 'Late.' } });
    const items = proposalItems(sheetPlan);
    expect(items.every((item) => item.label === '')).toBe(true);
    const titles = (dictionary: typeof en, own: (typeof labels)[number]) => proposalSteps(sheetPlan.before, items).map((step) => changeTitle(step, srd, own, dictionary));
    expect(titles(en, labels[0])).toEqual(['Species', 'Ability scores', 'Story']);
    expect(titles(de, labels[1])).toEqual(['Spezies', 'Attributswerte', 'Geschichte']);
    expect(parseDmProposal(JSON.parse(JSON.stringify({ version: PROPOSAL_VERSION, items, message: '' })))?.items).toEqual(items);
  });

  it('is empty when nothing differs and refuses what cannot be read', () => {
    const character = loaded();
    expect(isEmptyPlan(planUpdate(character, updateRequest({ species: 'human' }), labels))).toBe(true);
    expect(() => planUpdate(character, updateRequest({ hp: 999 }), labels)).toThrow(/maximum/);
    expect(() => planUpdate(loaded({ play: null }), updateRequest({ hp: 3 }), labels)).toThrow(/player must open/);
    expect(() => planUpdate(character, updateRequest({ coins: { gp: 3 } }), labels)).toThrow(/inventory/);
    const ledger = { changes: [], book: defaultCurrencyBook(), conditions: defaultConditionSettings() };
    const holdings = { coins: { 'srd:gp': 3 }, items: [] };
    expect(() => planUpdate(loaded({ ledger, holdings }), updateRequest({ background: 'sage', coins: { gp: 5 } }), labels)).toThrow(/second call/);
    expect(planUpdate(loaded({ ledger, holdings }), updateRequest({ coins: { gp: 5 } }), labels).inventory?.coins).toEqual({ 'srd:gp': 2 });
    expect(() => planUpdate(character, updateRequest({ xp: 100 }), labels)).toThrow(/rules/);
    expect(() => planUpdate(loaded({ missing: ['content'] }), updateRequest({ species: 'elf' }), labels)).toThrow(/content/);
  });
});
