import { describe, expect, it } from 'vitest';
import { fighterBuild } from '../../rules/srd521/__tests__/fixtures';
import { mergeSections } from '../mergeOwn';
import type { EditableSections } from '../edits';

const ID = '0193a1b2-0000-7000-8000-00000000c001';
const PORTRAIT = { path: 'portraits/a', key: 'k', iv: 'i', mime: 'image/webp' } as unknown as EditableSections['card']['portrait'];
const fields = { appearance: '', personality: '', ideals: '', bonds: '', flaws: '', backstory: 'Before.', secrets: '' };
const base = (): EditableSections => ({
  card: { version: 1, name: 'Brom', portrait: null, classLabel: 'Fighter 1', speciesLabel: 'Human', level: 1 },
  sheet: { version: 1, build: fighterBuild(), notes: 'Note.' },
  story: { version: 1, fields: { ...fields } },
});
const changed = (change: (sections: EditableSections) => void) => {
  const sections = base();
  change(sections);
  return sections;
};

describe('own changes beside those of a DM role', () => {
  it('go together when they changed different parts', async () => {
    const mine = changed((next) => {
      next.sheet.notes = 'Mine.';
      next.card.portrait = PORTRAIT;
    });
    const theirs = changed((next) => {
      next.card.name = 'Bram';
      if (next.story) next.story.fields.backstory = 'After.';
    });
    expect(await mergeSections(ID, base(), mine, theirs)).toEqual({ ...theirs, card: { ...theirs.card, portrait: PORTRAIT }, sheet: { ...theirs.sheet, notes: 'Mine.' } });
  });

  it('wait for the owner when both changed the same part differently', async () => {
    const [mine, theirs] = ['Mine.', 'Theirs.'].map((text) => changed((next) => void (next.sheet.notes = text)));
    expect(await mergeSections(ID, base(), mine, theirs)).toBeNull();
    expect(await mergeSections(ID, base(), mine, mine)).toEqual(mine);
  });

  it('take theirs where nothing was changed here', async () => {
    const theirs = changed((next) => void (next.card.name = 'Bram'));
    expect(await mergeSections(ID, base(), base(), theirs)).toEqual(theirs);
  });

  it('keep a story that was written for the first time', async () => {
    const without = { ...base(), story: null };
    expect(await mergeSections(ID, without, base(), { ...without, card: { ...without.card, name: 'Bram' } })).toMatchObject({ card: { name: 'Bram' }, story: { fields: { backstory: 'Before.' } } });
  });
});
