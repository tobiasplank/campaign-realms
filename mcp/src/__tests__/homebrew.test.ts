import { describe, expect, it } from 'vitest';
import { changedPayload, changeLines, deadReferences, HOMEBREW_KINDS, homebrewPayload, parseHomebrewArgs, parseHomebrewChange, schemaKind } from '../tools/homebrew';
import { FORMAT_EXAMPLES, formatText, referencesOf } from '../homebrewFormat';
import { srd } from '../../../src/lib/rules/srd521/__tests__/fixtures';
import { InputError } from '../input';
import { LIBRARY_CONTENT } from '../../../src/lib/campaignContent/kinds';
import { parseContentPayload } from '../../../src/lib/campaignContent/registry';

const LINEAGE = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
// An invented sword built on the SRD longsword's data ([LEGAL-1]: tests use invented entries)
const LONGSWORD = { cost: 1500, weight: 3, groups: ['martial-weapon'], weapon: { category: 'martial', range: 'melee', damage: { dice: '1d8', type: 'slashing' }, properties: ['versatile'], mastery: 'sap', versatileDice: '1d10' } };

describe('homebrew drafts (plan MCP server, drafts only DM roles see)', () => {
  it('reads the arguments and needs data or a template', () => {
    expect(parseHomebrewArgs({ kind: 'item', name: ' Ashwood Blade ', template: 'Longsword', data: { cost: 5000 }, basis: 'own' })).toEqual({ kind: 'item', language: 'en', name: 'Ashwood Blade', description: '', template: 'longsword', data: { cost: 5000 }, addFeatures: [], basis: 'own', source: { kind: 'own', text: '' } });
    expect(parseHomebrewArgs({ kind: 'spell', name: 'x', data: { level: 1 }, basis: 'own', language: 'de', ai: 'translated' })).toMatchObject({ language: 'de', ai: 'translated' });
    expect(() => parseHomebrewArgs({ kind: 'item', name: 'x', basis: 'own' })).toThrow(InputError);
    expect(() => parseHomebrewArgs({ kind: 'ruleset', name: 'x', basis: 'own', data: { a: 1 } })).toThrow(InputError);
    expect(() => parseHomebrewArgs({ kind: 'item', name: 'x', template: 'long sword', basis: 'own' })).toThrow(InputError);
    expect(() => parseHomebrewArgs({ kind: 'item', name: 'x', data: [], basis: 'own' })).toThrow(InputError);
    expect(() => parseHomebrewArgs({ kind: 'item', name: 'x', data: { notes: 'y'.repeat(41_000) }, basis: 'own' })).toThrow(InputError);
    expect(schemaKind('creature')).toBe('monster');
  });

  it('puts the given fields over the template and marks the draft', () => {
    const args = parseHomebrewArgs({ kind: 'item', name: 'Ashwood Blade', description: 'A blade of pale wood.', template: 'longsword', data: { cost: 5000 }, basis: 'own' });
    const payload = homebrewPayload(args, LONGSWORD, LINEAGE, 'generated');
    expect(payload).toMatchObject({ v: 1, lineageId: LINEAGE, name: { en: 'Ashwood Blade' }, description: { en: 'A blade of pale wood.' }, ai: 'generated' });
    expect(payload.data).toMatchObject({ cost: 5000, weapon: { damage: { dice: '1d8' } } });
    expect(parseContentPayload(LIBRARY_CONTENT, 'item', payload)).toEqual({ ok: true, value: { kind: 'item', payload } });
  });

  it('answers with the parser\'s problems when the data does not fit', () => {
    const args = parseHomebrewArgs({ kind: 'item', name: 'Broken', data: { cost: -5 }, basis: 'own' });
    expect(() => homebrewPayload(args, null, LINEAGE, 'generated')).toThrow(/does not fit the item schema/);
  });
});

describe('content from material the user provides (plan 20261222, steps 3 and 4)', () => {
  const draft = (kind: string, data: unknown, extra: object = {}) => parseHomebrewArgs({ kind, name: 'Reedfolk', data, basis: 'own', ...extra });

  it('asks what an entry rests on and for its source', () => {
    expect(() => parseHomebrewArgs({ kind: 'feat', name: 'x', data: { a: 1 } })).toThrow(/basis/);
    expect(() => draft('feat', { a: 1 }, { basis: 'material' })).toThrow(/source/);
    expect(() => draft('feat', { a: 1 }, { basis: 'values', source: 'y'.repeat(201) })).toThrow(InputError);
    expect(draft('feat', { a: 1 }, { basis: 'values', source: 'Table notes, p. 3' }).source).toEqual({ kind: 'book', text: 'Table notes, p. 3' });
  });

  it('explains every kind, and its examples pass the content parser', () => {
    for (const kind of HOMEBREW_KINDS) expect(formatText(kind)).toContain(`# Data of a ${kind}`);
    for (const kind of ['background', 'feat', 'species', 'language', 'spell'] as const) {
      const data = FORMAT_EXAMPLES[kind];
      expect(data, kind).toBeDefined();
      const payload = homebrewPayload(draft(kind, data), null, LINEAGE, 'generated');
      expect(payload.source).toEqual({ kind: 'own', text: '' });
      expect(deadReferences(data, srd, { entries: [] }), kind).toEqual([]);
    }
  });

  it('refuses fields that mean nothing and references that lead nowhere', () => {
    const species = { ...FORMAT_EXAMPLES.species, grant: [] };
    expect(() => homebrewPayload(draft('species', species), null, LINEAGE, 'generated')).toThrow(/Unknown fields.*grant/);
    const background = { ...FORMAT_EXAMPLES.background, feat: { feat: `campaign:${LINEAGE}@1` }, grants: [{ type: 'cast-spells', spells: [{ level: 1, spell: 'no-such-spell' }] }] };
    expect(deadReferences(background, srd, { entries: [] })).toEqual([`feat "campaign:${LINEAGE}@1"`, 'spell "no-such-spell"']);
  });

  it('takes a field of the template away with null', () => {
    const args = draft('background', { feat: null, featChoice: { category: 'origin' } });
    expect(homebrewPayload(args, FORMAT_EXAMPLES.background, LINEAGE, 'generated').data).not.toHaveProperty('feat');
  });

  it('finds references in effects, options and equipment', () => {
    const refs = referencesOf({
      options: { water: [{ key: 'a', spells: [{ level: 1, spell: 'light' }] }] },
      startingEquipment: [{ key: 'a', items: [{ item: 'rope', quantity: 1 }] }],
      grants: [{ type: 'proficiency', languages: ['elvish'], tools: ['herbalism-kit'], skills: ['stealth'] }, { type: 'choice', choose: 'skill', from: ['arcana'] }, { type: 'choice', choose: 'language', from: ['dwarvish'] }],
    });
    expect(refs.map(({ kind, ref }) => `${kind}:${ref}`).sort()).toEqual(['item:herbalism-kit', 'item:rope', 'language:dwarvish', 'language:elvish', 'spell:light']);
  });
});

describe('classes and subclasses (plan 20261222_plan_assistant_gaps.md, section 4)', () => {
  const fighter = srd.get('class', 'srd:class:fighter')!.data;
  const step = { key: 'ember-step', level: 3, name: { en: 'Ember Step' }, description: { en: '' }, grants: [{ type: 'action', name: { en: 'Ember Step' }, cost: 'bonus', does: 'self' }] };
  const levelsWith = (data: unknown, key: string) => (data as { levels: { level: number; features: string[] }[] }).levels.filter((row) => row.features.includes(key)).map((row) => row.level);

  it('drafts a class from an SRD class and enters single features in the class table', () => {
    const args = parseHomebrewArgs({ kind: 'class', name: 'Emberguard', template: 'fighter', addFeatures: [step], data: { hitDie: 8 }, basis: 'own' });
    const { data } = homebrewPayload(args, fighter, LINEAGE, 'generated');
    expect(data).toMatchObject({ hitDie: 8 });
    expect(levelsWith(data, 'ember-step')).toEqual([3]);
    // Features gained several times keep their rows
    expect(levelsWith(data, 'ability-score-improvement')).toEqual(levelsWith(fighter, 'ability-score-improvement'));
  });

  it('moves a changed feature to its new level and replaces it by its key', () => {
    const stored = homebrewPayload(parseHomebrewArgs({ kind: 'class', name: 'Emberguard', template: 'fighter', addFeatures: [step], basis: 'own' }), fighter, LINEAGE, 'generated');
    const next = changedPayload('class', stored, parseHomebrewChange({ addFeatures: [{ ...step, level: 5 }] }));
    expect(levelsWith(next.data, 'ember-step')).toEqual([5]);
    expect((next.data.features as { key: string }[]).filter((feature) => feature.key === 'ember-step')).toHaveLength(1);
  });

  it('drafts a subclass and finds the class it names', () => {
    const args = parseHomebrewArgs({ kind: 'subclass', name: 'Way of Embers', data: { class: 'monk', features: [step] }, basis: 'own' });
    expect(homebrewPayload(args, null, LINEAGE, 'generated').data).toMatchObject({ class: 'monk' });
    expect(referencesOf({ class: 'monk' })).toEqual([{ kind: 'class', ref: 'monk' }]);
    expect(deadReferences({ class: 'embermonk' }, srd, { entries: [] })).toEqual(['class "embermonk"']);
  });

  it('refuses single features where the kind has none', () => {
    expect(() => homebrewPayload(parseHomebrewArgs({ kind: 'item', name: 'x', template: 'longsword', addFeatures: [step], basis: 'own' }), LONGSWORD, LINEAGE, 'generated')).toThrow(/addFeatures/);
    expect(() => parseHomebrewChange({ addFeatures: [step, step] })).toThrow(/twice/);
    expect(() => parseHomebrewChange({ addFeatures: [{ name: 'x' }] })).toThrow(InputError);
  });
});

describe('the AI mark of content entries', () => {
  const entry = { v: 1, lineageId: LINEAGE, name: { en: 'Ashwood Blade' }, description: { en: '' }, data: LONGSWORD };

  it('keeps entries without a mark and reads older and staged marks', () => {
    expect(parseContentPayload(LIBRARY_CONTENT, 'item', entry)).toEqual({ ok: true, value: { kind: 'item', payload: entry } });
    expect(parseContentPayload(LIBRARY_CONTENT, 'item', { ...entry, ai: true })).toEqual({ ok: true, value: { kind: 'item', payload: { ...entry, ai: 'generated' } } });
    expect(parseContentPayload(LIBRARY_CONTENT, 'item', { ...entry, ai: 'assisted' })).toEqual({ ok: true, value: { kind: 'item', payload: { ...entry, ai: 'assisted' } } });
    expect(parseContentPayload(LIBRARY_CONTENT, 'item', { ...entry, ai: 'mostly' }).ok).toBe(false);
    expect(parseContentPayload(LIBRARY_CONTENT, 'item', { ...entry, ai: false }).ok).toBe(false);
  });
});

describe('changing an entry (plan 20261222_plan_assistant_gaps.md, step 3)', () => {
  const stored = homebrewPayload(parseHomebrewArgs({ kind: 'species', name: 'Reedfolk', description: 'River people.', data: FORMAT_EXAMPLES.species, basis: 'own' }), null, LINEAGE, 'generated');
  const change = (input: object) => changedPayload('species', stored, parseHomebrewChange({ ...input }));

  it('reads strictly', () => {
    expect(() => parseHomebrewChange({})).toThrow(/what changes/);
    expect(() => parseHomebrewChange({ source: 'A book' })).toThrow(/basis/);
    expect(() => parseHomebrewChange({ basis: 'material' })).toThrow(/source/);
    expect(() => parseHomebrewChange({ addOptions: { current: {} } })).toThrow(/list of options/);
    expect(() => parseHomebrewChange({ addOptions: { current: [{ key: 'x' }] }, data: { options: {} } })).toThrow(/either/);
  });

  it('replaces only what is named and shows old and new values', () => {
    const next = change({ description: 'People of the reeds.', data: { speed: 35, darkvision: null } });
    expect(next).toMatchObject({ lineageId: LINEAGE, name: { en: 'Reedfolk' }, description: { en: 'People of the reeds.' }, ai: 'generated', source: { kind: 'own', text: '' } });
    expect(next.data.speed).toBe(35);
    expect(next.data.darkvision).toBeUndefined();
    expect(next.data.traits).toEqual(stored.data.traits);
    expect(changeLines(stored, next)).toEqual(['- description (en)', '  before: River people.', '  after: People of the reeds.', '- data.speed', '  before: 30', '  after: 35', '- data.darkvision', '  before: 60', '  after: (none)']);
    expect(changeLines(stored, change({ data: { speed: 30 } }))).toEqual([]);
    expect(change({ basis: 'material', source: 'Table notes, p. 3' }).source).toEqual({ kind: 'book', text: 'Table notes, p. 3' });
    expect(changedPayload('species', { ...stored, ai: undefined }, parseHomebrewChange({ data: { speed: 35 } })).ai).toBe('assisted');
  });

  it('adds a lineage without repeating the others', () => {
    const rapids = { key: 'rapids', name: { en: 'Rapids' }, spells: [{ level: 1, spell: 'misty-step', free: 1, recharge: 'short' }] };
    const options = change({ addOptions: { current: [rapids] } }).data.options as Record<string, { key: string }[]>;
    expect(options.current.map((option) => option.key)).toEqual(['spring', 'delta', 'rapids']);
    // Only the new one shows, not the whole list twice
    expect(changeLines(stored, change({ addOptions: { current: [rapids] } }))).toEqual(['- data.options.current.rapids', '  before: (none)', `  after: ${JSON.stringify(rapids)}`]);
    const replaced = change({ addOptions: { current: [{ ...rapids, key: 'delta' }] } }).data.options as Record<string, { key: string }[]>;
    expect(replaced.current.map((option) => option.key)).toEqual(['spring', 'delta']);
    expect(() => change({ addOptions: { lineage: [rapids] } })).toThrow(/It has: ability-scores, current/);
    expect(() => change({ addOptions: { current: [{ ...rapids, spells: [{ level: 1, spell: 'misty-step', recharge: 'short' }] }] } })).toThrow(/Nothing was written/);
    expect(() => changedPayload('feat', stored, parseHomebrewChange({ addOptions: { current: [rapids] } }))).toThrow(/only for species/);
  });

  it('asks for the language when an entry has texts in several', () => {
    const both = { ...stored, name: { en: 'Reedfolk', de: 'Schilfvolk' } };
    expect(() => changedPayload('species', both, parseHomebrewChange({ name: 'x' }))).toThrow(/language/);
    const words = { ...stored, name: { en: 'Knot Speech', de: 'Knotenschrift' }, description: { en: 'Old.', de: 'Alt.' }, data: { rarity: 'rare' } };
    expect(changedPayload('language', words, parseHomebrewChange({ name: 'Knotensprache', language: 'de' })).name).toEqual({ en: 'Knot Speech', de: 'Knotensprache' });
  });
});
