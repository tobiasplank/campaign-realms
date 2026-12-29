/** The owner's wizard stores its draft while another device took over what a DM role changed */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';
import { fighterBuild } from '../../rules/srd521/__tests__/fixtures';
import type { SectionHandle } from '../client';
import type { EditableSections } from '../edits';
import { saveDraft, type StoredDraft } from '../ownSave';

type Section = keyof EditableSections;
const server = vi.hoisted(() => ({ sections: {} as Record<string, unknown>, revisions: {} as Record<string, number> }));
vi.mock('../client', async (original) => ({
  ...(await original<object>()),
  fetchOwnCharacter: async () => ({ keyVersion: 1, rekeyRequired: false, sections: {} }),
  openOwnSection: async (_id: string, section: string) =>
    server.sections[section] ? { ok: true, value: structuredClone(server.sections[section]), handle: { key: new Uint8Array(32), keyVersion: 1, revision: server.revisions[section] } } : { ok: false, reason: 'missing' },
}));
const { CharacterApiError } = await import('../client');

const identity = {} as Identity;
const start = (): EditableSections => ({
  card: { version: 1, name: 'Brom', portrait: null, classLabel: 'Fighter 1', speciesLabel: 'Human', level: 1 },
  sheet: { version: 1, build: { ...fighterBuild(), level: 1 }, notes: 'Note.' },
  story: null,
});
const change = (from: EditableSections, edit: (sections: EditableSections) => void) => {
  const next = structuredClone(from);
  edit(next);
  return next;
};
/** The player types notes, the DM role changes the build */
const types = (notes: string, from = start()) => change(from, (next) => void (next.sheet.notes = notes));
const lowers = (next: EditableSections) => void (next.sheet.build.level = 2);
let target: StoredDraft;
/** Saves the server refuses before it takes one again */
let failures: { section: Section; status: number }[] = [];

const save = async (section: Section, value: unknown, handle: SectionHandle) => {
  if (failures[0]?.section === section) throw new CharacterApiError(failures.shift()!.status, 'refused');
  if (handle.revision !== server.revisions[section]) throw new CharacterApiError(409, 'changed');
  server.sections[section] = structuredClone(value);
  server.revisions[section] += 1;
  return { ...handle, revision: server.revisions[section] };
};
const stores = (mine: EditableSections, merges = true) => saveDraft(target, mine, identity, merges, save);
/** Another device of the owner stored */
const elsewhere = (edit: (sections: EditableSections) => void) => {
  const next = change({ story: null, ...server.sections } as unknown as EditableSections, edit);
  for (const section of ['card', 'sheet', 'story'] as const) {
    if (JSON.stringify(next[section] ?? null) === JSON.stringify(server.sections[section] ?? null)) continue;
    server.sections[section] = next[section];
    server.revisions[section] = (server.revisions[section] ?? 0) + 1;
  }
};

beforeEach(() => {
  failures = [];
  const { card, sheet } = start();
  server.sections = { card, sheet };
  server.revisions = { card: 1, sheet: 1, story: 0 };
  const texts = { card: JSON.stringify(card), sheet: JSON.stringify(sheet) };
  const handle = { key: new Uint8Array(32), keyVersion: 1, revision: 1 };
  target = { id: '0193a1b2-0000-7000-8000-00000000c001', keyVersion: 1, handles: { card: handle, sheet: handle }, saved: { ...texts }, from: { ...texts } };
});

describe('saving a draft while a DM role changed something else', () => {
  it('keeps both', async () => {
    elsewhere(lowers);
    await stores(types('Mine.'));
    expect(server.sections.sheet).toMatchObject({ notes: 'Mine.', build: { level: 2 } });
  });

  it.each([429, 500])('keeps both when the save after that fails once with %i', async (status) => {
    elsewhere(lowers);
    const refuseSecond = async (section: Section, value: unknown, handle: SectionHandle) => {
      try {
        return await save(section, value, handle);
      } catch (err) {
        if (err instanceof CharacterApiError && err.status === 409) failures = [{ section: 'sheet', status }];
        throw err;
      }
    };
    await expect(saveDraft(target, types('Mine.'), identity, true, refuseSecond)).rejects.toMatchObject({ status });
    expect(server.sections.sheet).toMatchObject({ notes: 'Note.', build: { level: 2 } });
    await stores(types('Mine.'));
    expect(server.sections.sheet).toMatchObject({ notes: 'Mine.', build: { level: 2 } });
    // The draft still knows nothing of the change, whatever is typed next
    await stores(types('Mine again.'));
    expect(server.sections.sheet).toMatchObject({ notes: 'Mine again.', build: { level: 2 } });
  });

  it('keeps both when only a part was stored', async () => {
    elsewhere((next) => {
      lowers(next);
      next.card.level = 2;
    });
    const mine = change(types('Mine.'), (next) => void (next.card.name = 'Bram'));
    failures = [{ section: 'card', status: 500 }];
    await expect(stores(mine)).rejects.toMatchObject({ status: 500 });
    expect(server.sections.sheet).toMatchObject({ notes: 'Mine.', build: { level: 2 } });
    expect(server.sections.card).toMatchObject({ name: 'Brom', level: 2 });
    await stores(mine);
    expect(server.sections.card).toMatchObject({ name: 'Bram', level: 2 });
    expect(server.sections.sheet).toMatchObject({ notes: 'Mine.', build: { level: 2 } });
  });

  it('stores nothing over a part both changed, also when it is tried again', async () => {
    elsewhere((next) => void (next.sheet.notes = 'Theirs.'));
    await expect(stores(types('Mine.'))).rejects.toMatchObject({ status: 409 });
    await expect(stores(types('Mine.'))).rejects.toMatchObject({ status: 409 });
    expect(server.sections.sheet).toMatchObject({ notes: 'Theirs.' });
  });

  it('leaves a draft that no DM role can change to the member', async () => {
    elsewhere(lowers);
    await expect(stores(types('Mine.'), false)).rejects.toMatchObject({ status: 409 });
  });

  it('skips what did not change', async () => {
    await stores(start());
    expect(server.revisions).toEqual({ card: 1, sheet: 1, story: 0 });
  });
});
