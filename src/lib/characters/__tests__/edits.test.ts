import { describe, expect, it } from 'vitest';
import { applyEdit, editConflicts, makeEdit, parseCharacterEdit, type EditableSections } from '../edits';
import { fighterBuild, ref } from '../../rules/srd521/__tests__/fixtures';

const ID = '0193a1b2-0000-7000-8000-000000000001';

const sections = (): EditableSections => ({
  card: { version: 1, name: 'Brom', portrait: null, art: 'species-human', classLabel: 'Fighter 1', speciesLabel: 'Human', level: 1 },
  sheet: { version: 1, build: fighterBuild(), notes: 'Own note.', companions: [{ id: 'c1', creature: 'srd:monster:wolf', name: 'Grey' }] },
  story: { version: 1, fields: { appearance: '', personality: '', ideals: 'Old ideal.', bonds: '', flaws: '', backstory: '', secrets: '' }, profile: { age: '30' } },
});

const changed = (change: (draft: EditableSections) => void): EditableSections => {
  const draft = sections();
  change(draft);
  return draft;
};
const editOf = async (draft: EditableSections, former: Parameters<typeof makeEdit>[4] = null, stored = sections()) => {
  const edit = await makeEdit(ID, stored, sections(), draft, former);
  if (!edit) throw new Error('nothing changed');
  return edit;
};
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

const elf = changed((draft) => {
  draft.sheet.build = { ...draft.sheet.build, species: ref('species', 'elf') };
  draft.card = { ...draft.card, speciesLabel: 'Elf' };
});

describe('making an edit', () => {
  it('holds only what differs', async () => {
    expect(await makeEdit(ID, sections(), sections(), sections(), null)).toBeNull();
    const edit = await editOf(changed((draft) => void (draft.sheet.notes = 'New note.')));
    expect(Object.keys(edit).sort()).toEqual(['notes', 'v']);
  });

  it('never names a story the DM roles cannot read', async () => {
    const hidden = { ...sections(), story: null };
    const draft = changed((next) => {
      next.card.name = 'Bram';
      next.story = null;
    });
    expect(Object.keys((await makeEdit(ID, hidden, hidden, draft, null)) ?? {}).sort()).toEqual(['name', 'v']);
  });

  it('is read by the strict parser and by nothing looser', async () => {
    const edit = await editOf(elf);
    expect(parseCharacterEdit(wire(edit))).toEqual(wire(edit));
    expect(parseCharacterEdit({ v: 1 })).toBeNull();
    expect(parseCharacterEdit({ ...edit, v: 2 })).toBeNull();
    expect(parseCharacterEdit({ ...edit, portrait: null })).toBeNull();
    expect(parseCharacterEdit({ v: 1, notes: { base: 'x', value: 'y' } })).toBeNull();
    expect(parseCharacterEdit({ v: 1, name: { base: edit.build?.base, value: '' } })).toBeNull();
    expect(parseCharacterEdit({ v: 1, story: { diary: { base: edit.build?.base, value: 'y' } } })).toBeNull();
  });
});

describe('taking an edit over', () => {
  it('changes the named parts and keeps the rest', async () => {
    const edit = await editOf(elf);
    expect(await editConflicts(ID, sections(), edit)).toEqual([]);
    const current = changed((draft) => {
      draft.sheet.notes = 'Written since.';
      delete draft.sheet.companions;
    });
    expect(await editConflicts(ID, current, edit)).toEqual([]);
    const next = applyEdit(current, edit);
    expect(next.sheet.build.species).toBe(ref('species', 'elf'));
    expect(next.sheet.notes).toBe('Written since.');
    expect(next.sheet).not.toHaveProperty('companions');
    expect(next.story).toEqual(current.story);
    // The painted portrait of the former species goes, as in the wizard
    expect(next.card).toEqual({ version: 1, name: 'Brom', portrait: null, classLabel: 'Fighter 1', speciesLabel: 'Elf', level: 1 });
  });

  it('asks where the owner changed the same part, and keeps theirs on request', async () => {
    const edit = await editOf(
      changed((draft) => {
        draft.sheet.notes = 'From the DM.';
        if (draft.story) draft.story.fields.ideals = 'From the DM.';
      }),
    );
    const current = changed((draft) => void (draft.sheet.notes = 'From the player.'));
    expect(await editConflicts(ID, current, edit)).toEqual(['notes']);
    const mine = applyEdit(current, edit, ['notes']);
    expect(mine.sheet).toBe(current.sheet);
    expect(mine.story?.fields.ideals).toBe('From the DM.');
    expect(applyEdit(current, edit).sheet.notes).toBe('From the DM.');
  });

  it('has nothing to ask when both wrote the same', async () => {
    const draft = changed((next) => void (next.sheet.notes = 'Same.'));
    expect(await editConflicts(ID, draft, await editOf(draft))).toEqual([]);
  });

  it('does not fit another character or a state its author never read', async () => {
    const edit = await editOf(elf);
    expect(await editConflicts('0193a1b2-0000-7000-8000-000000000002', sections(), edit)).toEqual(['build']);
    const forged = { v: 1 as const, notes: { base: `${'A'.repeat(43)}=`, value: 'Forged.' } };
    expect(await editConflicts(ID, sections(), forged)).toEqual(['notes']);
  });

  it('empties a profile', async () => {
    const edit = await editOf(changed((draft) => void delete draft.story?.profile));
    expect(edit.profile?.value).toBeNull();
    expect(applyEdit(sections(), edit).story).not.toHaveProperty('profile');
  });

  it('gives both browsers the same bytes for the approval', async () => {
    const edit = await editOf(elf);
    const author = JSON.stringify(applyEdit(sections(), edit).sheet);
    const owner = JSON.stringify(applyEdit(wire(sections()) as EditableSections, parseCharacterEdit(wire(edit)) ?? edit).sheet);
    expect(owner).toBe(author);
  });
});

describe('going on with an edit that waits', () => {
  it('still notices what the owner changed since the first one', async () => {
    const first = await editOf(changed((draft) => void (draft.sheet.notes = 'First.')));
    const stored = changed((draft) => void (draft.sheet.notes = 'From the player.'));
    const second = await makeEdit(ID, stored, stored, changed((draft) => void (draft.sheet.notes = 'Second.')), first);
    expect(second?.notes?.value).toBe('Second.');
    expect(await editConflicts(ID, stored, second ?? first)).toEqual(['notes']);
  });
});
