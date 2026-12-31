import { describe, expect, it } from 'vitest';
import { applyEdit, decideParts, editConflicts, editPayload, isProven, makeEdit, openParts, parseCharacterEdit, proveEdit, type CharacterEdit, type EditableSections } from '../edits';
import { askAgain, isPutOff, putOffEdit } from '../editLater';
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
const KEYS = { sheet: new Uint8Array(32).fill(1), story: new Uint8Array(32).fill(2) };
const payload = async (edit: CharacterEdit) => editPayload(await proveEdit(ID, edit, KEYS));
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
    const stored = await payload(edit);
    const { proof } = await proveEdit(ID, edit, KEYS);
    expect(parseCharacterEdit(wire(stored))).toEqual({ edit: wire(edit), proof });
    expect(parseCharacterEdit(wire(edit))).toBeNull();
    expect(parseCharacterEdit({ v: 1, proof })).toBeNull();
    expect(parseCharacterEdit({ ...stored, v: 2 })).toBeNull();
    expect(parseCharacterEdit({ ...stored, proof: 'short' })).toBeNull();
    expect(parseCharacterEdit({ ...stored, portrait: null })).toBeNull();
    expect(parseCharacterEdit({ v: 1, proof, notes: { base: 'x', value: 'y' } })).toBeNull();
    expect(parseCharacterEdit({ v: 1, proof, name: { base: edit.build?.base, value: '' } })).toBeNull();
    expect(parseCharacterEdit({ v: 1, proof, story: { diary: { base: edit.build?.base, value: 'y' } } })).toBeNull();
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
    const owner = JSON.stringify(applyEdit(wire(sections()) as EditableSections, parseCharacterEdit(wire(await payload(edit)))?.edit ?? edit).sheet);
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

describe('the proof of an edit', () => {
  const written = () => editOf(changed((draft) => void (draft.sheet.notes = 'New note.')));

  it('holds for this character, these values and these keys', async () => {
    const proven = await proveEdit(ID, await written(), KEYS);
    expect(await isProven(ID, proven, KEYS)).toBe(true);
    // The story doesn't count where the edit leaves it alone
    expect(await isProven(ID, proven, { ...KEYS, story: null })).toBe(true);
    expect(await isProven('0193a1b2-0000-7000-8000-000000000002', proven, KEYS)).toBe(false);
    expect(await isProven(ID, proven, { ...KEYS, sheet: KEYS.story })).toBe(false);
    const other = { ...proven.edit, notes: { base: proven.edit.notes?.base ?? '', value: 'Another note.' } };
    expect(await isProven(ID, { edit: other, proof: proven.proof }, KEYS)).toBe(false);
  });

  it('needs the key of the story where the edit touches it', async () => {
    const edit = await editOf(changed((draft) => void (draft.story && (draft.story.fields.bonds = 'New bond.'))));
    await expect(proveEdit(ID, edit, { ...KEYS, story: null })).rejects.toThrow('story-key-missing');
    const proven = await proveEdit(ID, edit, KEYS);
    expect(await isProven(ID, proven, KEYS)).toBe(true);
    expect(await isProven(ID, proven, { ...KEYS, story: KEYS.sheet })).toBe(false);
    expect(await isProven(ID, proven, { ...KEYS, story: null })).toBe(false);
  });

  it('names every part that differs for the question', async () => {
    const edit = await written();
    expect(openParts(sections(), edit)).toEqual(['notes']);
    expect(openParts(applyEdit(sections(), edit), edit)).toEqual([]);
  });
});

describe('putting an edit off', () => {
  it('holds for exactly this one', () => {
    const map = new Map<string, string>();
    const store = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key) };
    putOffEdit(ID, { id: 'a', revision: 1 }, store);
    expect(isPutOff(ID, { id: 'a', revision: 1 }, store)).toBe(true);
    expect(isPutOff(ID, { id: 'a', revision: 2 }, store)).toBe(false);
    expect(isPutOff(ID, { id: 'b', revision: 1 }, store)).toBe(false);
    askAgain(ID, store);
    expect(isPutOff(ID, { id: 'a', revision: 1 }, store)).toBe(false);
    expect(isPutOff(ID, { id: 'a', revision: 1 }, null)).toBe(false);
  });
});

describe('the owner decides', () => {
  it('keeps their own version of every part they did not take over', () => {
    expect(decideParts(['name', 'build'])).toEqual({ parts: ['name', 'build'], keep: ['name', 'build'] });
    expect(decideParts(['name', 'build'], new Set(['build']))).toEqual({ parts: ['name', 'build'], keep: ['name'] });
  });
});
