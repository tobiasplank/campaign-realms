import { describe, expect, it } from 'vitest';
import { compareFields, diffFields, fieldText, flattenFields } from '../diff';

const payload = (patch: Record<string, unknown> = {}) => ({
  v: 1,
  lineageId: 'srd:feat:alert',
  name: { en: 'Alert', de: 'Aufmerksam' },
  description: { en: '' },
  data: {
    repeatable: false,
    features: [
      { key: 'initiative', name: { en: 'Initiative' }, text: { en: 'Add your PB.' } },
      { key: 'swap', name: { en: 'Swap' }, text: { en: 'Swap initiative.' } },
    ],
    skills: ['perception', 'stealth'],
    ...patch,
  },
});

describe('flattenFields', () => {
  it('splits localized texts per language and keyed lists per key', () => {
    const fields = flattenFields(payload());
    expect([...fields.keys()]).toContain('name/de');
    expect([...fields.keys()]).toContain('data/features/#swap/text/en');
    expect(fields.get('data/skills')?.value).toEqual(['perception', 'stealth']);
  });
});

describe('diffFields', () => {
  it('finds changed, added and removed fields', () => {
    const before = payload();
    const after = payload({
      repeatable: true,
      features: [
        { key: 'new', name: { en: 'New' }, text: { en: 'Something new.' } },
        { key: 'initiative', name: { en: 'Initiative' }, text: { en: 'Add twice your PB.' } },
      ],
    });
    const changes = diffFields(before, after).map((change) => [change.path.join('/'), fieldText(change.before, 'en'), fieldText(change.after, 'en')]);
    expect(changes).toEqual([
      ['data/repeatable', 'false', 'true'],
      ['data/features/#new/key', '', 'new'],
      ['data/features/#new/name/en', '', 'New'],
      ['data/features/#new/text/en', '', 'Something new.'],
      ['data/features/#initiative/text/en', 'Add your PB.', 'Add twice your PB.'],
      ['data/features/#swap/key', 'swap', ''],
      ['data/features/#swap/name/en', 'Swap', ''],
      ['data/features/#swap/text/en', 'Swap initiative.', ''],
    ]);
  });

  it('ignores key order and finds nothing in equal payloads', () => {
    const a = { data: { x: 1, y: { de: 'a', en: 'b' } } };
    const b = { data: { y: { en: 'b', de: 'a' }, x: 1 } };
    expect(diffFields(a, b)).toEqual([]);
  });
});

describe('compareFields', () => {
  it('marks the rows that differ between versions', () => {
    const rows = compareFields([payload(), payload({ repeatable: true }), payload()]);
    expect(rows.find((row) => row.path.join('/') === 'data/repeatable')).toMatchObject({ values: [false, true, false], differs: true });
    expect(rows.find((row) => row.path.join('/') === 'name/en')?.differs).toBe(false);
  });

  it('treats missing, empty texts and empty lists as equal', () => {
    const rows = compareFields([{ description: { de: '' }, data: { tags: [] } }, { data: {} }]);
    expect(rows.every((row) => !row.differs)).toBe(true);
    expect(diffFields({ description: { de: '' } }, {})).toEqual([]);
  });
});

it('reads each list of "Only for" as one field with the stored names', () => {
  const item = (species: string, name: string) => ({ data: { wearers: { species: [{ ref: `srd:species:${species}`, name: { en: name } }] } } });
  const [change, ...others] = diffFields(item('dwarf', 'Dwarf'), item('elf', 'Elf'));
  expect(others).toEqual([]);
  expect([change.path.join('/'), fieldText(change.before, 'de'), fieldText(change.after, 'de')]).toEqual(['data/wearers/species', 'Dwarf', 'Elf']);
});
