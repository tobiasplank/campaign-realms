import { describe, expect, it } from 'vitest';
import { homebrewPayload, parseHomebrewArgs, schemaKind } from '../tools/homebrew';
import { InputError } from '../input';
import { parseContentPayload } from '../../../src/lib/campaignContent/payload';

const LINEAGE = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
// An invented sword built on the SRD longsword's data ([LEGAL-1]: tests use invented entries)
const LONGSWORD = { cost: 1500, weight: 3, groups: ['martial-weapon'], weapon: { category: 'martial', range: 'melee', damage: { dice: '1d8', type: 'slashing' }, properties: ['versatile'], mastery: 'sap', versatileDice: '1d10' } };

describe('homebrew drafts (plan MCP server, drafts only DM roles see)', () => {
  it('reads the arguments and needs data or a template', () => {
    expect(parseHomebrewArgs({ kind: 'item', name: ' Ashwood Blade ', template: 'Longsword', data: { cost: 5000 } })).toEqual({ kind: 'item', language: 'en', name: 'Ashwood Blade', description: '', template: 'longsword', data: { cost: 5000 } });
    expect(parseHomebrewArgs({ kind: 'spell', name: 'x', data: { level: 1 }, language: 'de', ai: 'translated' })).toMatchObject({ language: 'de', ai: 'translated' });
    expect(() => parseHomebrewArgs({ kind: 'item', name: 'x' })).toThrow(InputError);
    expect(() => parseHomebrewArgs({ kind: 'class', name: 'x', data: { a: 1 } })).toThrow(InputError);
    expect(() => parseHomebrewArgs({ kind: 'item', name: 'x', template: 'long sword' })).toThrow(InputError);
    expect(() => parseHomebrewArgs({ kind: 'item', name: 'x', data: [] })).toThrow(InputError);
    expect(() => parseHomebrewArgs({ kind: 'item', name: 'x', data: { notes: 'y'.repeat(41_000) } })).toThrow(InputError);
    expect(schemaKind('creature')).toBe('monster');
  });

  it('puts the given fields over the template and marks the draft', () => {
    const args = parseHomebrewArgs({ kind: 'item', name: 'Ashwood Blade', description: 'A blade of pale wood.', template: 'longsword', data: { cost: 5000 } });
    const payload = homebrewPayload(args, LONGSWORD, LINEAGE, 'generated');
    expect(payload).toMatchObject({ v: 1, lineageId: LINEAGE, name: { en: 'Ashwood Blade' }, description: { en: 'A blade of pale wood.' }, ai: 'generated' });
    expect(payload.data).toMatchObject({ cost: 5000, weapon: { damage: { dice: '1d8' } } });
    expect(parseContentPayload('item', payload)).toEqual({ ok: true, value: { kind: 'item', payload } });
  });

  it('answers with the parser\'s problems when the data does not fit', () => {
    const args = parseHomebrewArgs({ kind: 'item', name: 'Broken', data: { cost: -5 } });
    expect(() => homebrewPayload(args, null, LINEAGE, 'generated')).toThrow(/does not fit the item schema/);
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
