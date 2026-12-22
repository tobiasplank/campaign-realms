import { describe, expect, it } from 'vitest';
import { deadReferences, HOMEBREW_KINDS, homebrewPayload, parseHomebrewArgs, schemaKind } from '../tools/homebrew';
import { FORMAT_EXAMPLES, formatText, referencesOf } from '../homebrewFormat';
import { srd } from '../../../src/lib/rules/srd521/__tests__/fixtures';
import { InputError } from '../input';
import { parseContentPayload } from '../../../src/lib/campaignContent/payload';

const LINEAGE = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
// An invented sword built on the SRD longsword's data ([LEGAL-1]: tests use invented entries)
const LONGSWORD = { cost: 1500, weight: 3, groups: ['martial-weapon'], weapon: { category: 'martial', range: 'melee', damage: { dice: '1d8', type: 'slashing' }, properties: ['versatile'], mastery: 'sap', versatileDice: '1d10' } };

describe('homebrew drafts (plan MCP server, drafts only DM roles see)', () => {
  it('reads the arguments and needs data or a template', () => {
    expect(parseHomebrewArgs({ kind: 'item', name: ' Ashwood Blade ', template: 'Longsword', data: { cost: 5000 }, basis: 'own' })).toEqual({ kind: 'item', language: 'en', name: 'Ashwood Blade', description: '', template: 'longsword', data: { cost: 5000 }, basis: 'own', source: { kind: 'own', text: '' } });
    expect(parseHomebrewArgs({ kind: 'spell', name: 'x', data: { level: 1 }, basis: 'own', language: 'de', ai: 'translated' })).toMatchObject({ language: 'de', ai: 'translated' });
    expect(() => parseHomebrewArgs({ kind: 'item', name: 'x', basis: 'own' })).toThrow(InputError);
    expect(() => parseHomebrewArgs({ kind: 'class', name: 'x', basis: 'own', data: { a: 1 } })).toThrow(InputError);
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
    expect(parseContentPayload('item', payload)).toEqual({ ok: true, value: { kind: 'item', payload } });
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

describe('the AI mark of content entries', () => {
  const entry = { v: 1, lineageId: LINEAGE, name: { en: 'Ashwood Blade' }, description: { en: '' }, data: LONGSWORD };

  it('keeps entries without a mark and reads older and staged marks', () => {
    expect(parseContentPayload('item', entry)).toEqual({ ok: true, value: { kind: 'item', payload: entry } });
    expect(parseContentPayload('item', { ...entry, ai: true })).toEqual({ ok: true, value: { kind: 'item', payload: { ...entry, ai: 'generated' } } });
    expect(parseContentPayload('item', { ...entry, ai: 'assisted' })).toEqual({ ok: true, value: { kind: 'item', payload: { ...entry, ai: 'assisted' } } });
    expect(parseContentPayload('item', { ...entry, ai: 'mostly' }).ok).toBe(false);
    expect(parseContentPayload('item', { ...entry, ai: false }).ok).toBe(false);
  });
});
