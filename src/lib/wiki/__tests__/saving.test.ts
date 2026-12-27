/** Saving a form of the codex again after it stopped halfway, lost its answer or someone else was faster. The server is kept in memory. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { WikiDoc } from '../doc';
import { newWikiPayload } from '../entry';
import type { OpenWikiItem } from '../store';

interface Row {
  id: string;
  kind: string;
  visibility: string;
  revision: number;
  payload: { doc?: unknown; title?: string } & Record<string, unknown>;
}
const h = vi.hoisted(() => ({ rows: new Map<string, unknown>(), writes: [] as string[], fail: [] as ({ at: number; stored: boolean; error: unknown } | undefined)[], loads: 0, images: [] as string[] }));
const rows = h.rows as Map<string, Row>;

vi.mock('../../api/shared', async (original) => ({ ...(await original<object>()), campaignChanged: () => undefined }));
vi.mock('../images', async (original) => ({ ...(await original<object>()), deleteWikiImage: async (path: string) => void h.images.push(path) }));
vi.mock('../../campaignContent/library', async (original) => ({ ...(await original<object>()), saveWithRetry: async (save: () => Promise<unknown>) => save() }));
vi.mock('../../campaignContent/client', async (original) => {
  const actual = await original<typeof import('../../campaignContent/client')>();
  /** The next failure, at its write counted from now; `stored` when only the answer is lost */
  const step = (apply: () => void) => {
    const next = h.fail[0];
    if (next && next.at-- === 0) {
      h.fail.shift();
      if (next.stored) apply();
      throw next.error;
    }
    apply();
  };
  return {
    ...actual,
    fetchCampaignContent: async () => {
      h.loads++;
      return [...rows.values()].map((row) => ({ ...structuredClone(row), updatedAt: '', grants: [], rekeyRequired: false }));
    },
    openCampaignContent: async (_kinds: unknown, record: Row) => ({ ok: true, value: { kind: record.kind, payload: record.payload }, handle: { id: record.id, revision: record.revision } }),
    saveCampaignContent: async (_kinds: unknown, input: { id?: string; kind: string; visibility: string; payload: Row['payload']; previous?: { id: string; revision: number } | null }) => {
      const id = input.previous?.id ?? input.id ?? '';
      const now = rows.get(id);
      if ((now?.revision ?? 0) !== (input.previous?.revision ?? 0)) throw new actual.ContentRequestError(409, '', !input.previous);
      const row = { id, kind: input.kind, visibility: input.visibility, revision: (now?.revision ?? 0) + 1, payload: structuredClone(input.payload) };
      step(() => {
        rows.set(id, row);
        h.writes.push(id);
      });
      return { id, revision: row.revision };
    },
    deleteCampaignContent: async (_campaign: string, id: string) => {
      if (!rows.has(id)) throw new actual.ContentRequestError(404, '');
      step(() => {
        rows.delete(id);
        h.writes.push(`-${id}`);
      });
    },
  };
});

const { loadWiki } = await import('../store');
const { replaceOthers, saveWikiForm, saveWikiTextForm, WikiChangedError, wikiTry } = await import('../saving');

const ENTRY = '01a24300-0000-7000-8000-0000000000e1';
const F1 = '01a24300-0000-7000-8000-000000000001';
const F2 = '01a24300-0000-7000-8000-000000000002';
const F3 = '01a24300-0000-7000-8000-000000000003';
const KEYS = {} as CampaignKeys;
const ME = {} as Identity;
const recipients = { characters: [], memberships: [], publicKeys: [] };
const LOST = new TypeError('Failed to fetch');

const doc = (text: string, ...secrets: [string, string][]): WikiDoc => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }, ...secrets.map(([fid, secret]) => ({ type: 'text' as const, text: secret, marks: [{ type: 'secret' as const, attrs: { fid, audience: 'gm', veil: 'hidden' as const } }] }))] }],
});
const stored = async (): Promise<OpenWikiItem | null> => (await loadWiki('c1', KEYS, ME, ['wiki', 'wiki_fragment'])).items[0] ?? null;
const form = (live: OpenWikiItem | null) => {
  const state = wikiTry(ENTRY, live);
  return { state, save: (text: WikiDoc, title = 'Edda') => saveWikiForm(state, { campaignId: 'c1', payload: { ...newWikiPayload(ENTRY, title), doc: text }, visibility: 'party', reserved: new Set() }, live, recipients, KEYS, ME) };
};
const text = () => JSON.stringify([...rows.values()].map((row) => row.payload));

beforeEach(() => {
  rows.clear();
  Object.assign(h, { writes: [], fail: [], loads: 0, images: [] });
});

describe('saving an entry again', () => {
  it('goes on after a new entry whose answer was lost, without a second one', async () => {
    const { save } = form(null);
    h.fail = [{ at: 0, stored: true, error: LOST }];
    await expect(save(doc('Public. ', [F1, 'Secret.']))).rejects.toBe(LOST);
    await save(doc('Public. ', [F1, 'Secret.']));
    expect([...rows.keys()]).toEqual([ENTRY, F1]);
    expect(rows.get(ENTRY)?.revision).toBe(1);
  });

  it('stores the passages that are still missing when it stopped halfway', async () => {
    const { save } = form(null);
    h.fail = [{ at: 2, stored: false, error: LOST }];
    await expect(save(doc('Public. ', [F1, 'One.'], [F2, 'Two.']))).rejects.toBe(LOST);
    expect(rows.has(F2)).toBe(false);
    h.writes = [];
    await save(doc('Public. ', [F1, 'One.'], [F2, 'Two.']));
    expect(h.writes).toEqual([F2]);
  });

  it('knows its own version when the member typed on after a lost answer', async () => {
    await form(null).save(doc('First.', [F1, 'Old secret.']));
    const { save } = form(await stored());
    h.fail = [{ at: 0, stored: true, error: LOST }];
    await expect(save(doc('Second.', [F1, 'Old secret.']))).rejects.toBe(LOST);
    await save(doc('Third.'));
    expect(text()).toContain('Third.');
    expect(rows.has(F1)).toBe(false);
  });

  it('takes a passage as removed when only the answer to that was lost', async () => {
    await form(null).save(doc('First.', [F1, 'Secret.']));
    const { save } = form(await stored());
    h.fail = [{ at: 1, stored: true, error: LOST }];
    await expect(save(doc('Second.'))).rejects.toBe(LOST);
    await save(doc('Second.'));
    expect([...rows.keys()]).toEqual([ENTRY]);
  });
});

describe('when someone else changed the entry', () => {
  const others = async (change: (save: ReturnType<typeof form>['save']) => Promise<unknown>) => change(form(await stored()).save);

  it('replaces nothing before the member says so', async () => {
    await form(null).save(doc('First.'));
    const { state, save } = form(await stored());
    await others((other) => other(doc('Theirs.')));
    const refused = await save(doc('Mine.')).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(WikiChangedError);
    expect(text()).toContain('Theirs.');
    replaceOthers(state, (refused as InstanceType<typeof WikiChangedError>).latest);
    await save(doc('Mine.'));
    expect(text()).toContain('Mine.');
    expect(text()).not.toContain('Theirs.');
  });

  it('also hears it when only a passage changed, and keeps passages it never showed', async () => {
    await form(null).save(doc('First.', [F1, 'One.']));
    const { state, save } = form(await stored());
    await others((other) => other(doc('First.', [F1, 'Theirs.'], [F3, 'Added by them.'])));
    const refused = await save(doc('First.', [F1, 'Mine.'])).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(WikiChangedError);
    replaceOthers(state, (refused as InstanceType<typeof WikiChangedError>).latest);
    await save(doc('First.', [F1, 'Mine.']));
    expect(text()).toContain('Mine.');
    expect(text()).toContain('Added by them.');
  });

  it('goes on by itself when only the keys were renewed', async () => {
    await form(null).save(doc('First.'));
    const { save } = form(await stored());
    const row = rows.get(ENTRY)!;
    rows.set(ENTRY, { ...row, revision: row.revision + 1 });
    await save(doc('Mine.'));
    expect(text()).toContain('Mine.');
  });

  it('says so when the entry is gone, and stores it anew only on request', async () => {
    await form(null).save(doc('First.'));
    const { state, save } = form(await stored());
    h.fail = [{ at: 0, stored: false, error: LOST }];
    await expect(save(doc('Mine.'))).rejects.toBe(LOST);
    rows.clear();
    expect(await save(doc('Mine.')).catch((err: { latest: unknown }) => err.latest)).toBeNull();
    replaceOthers(state, null);
    await save(doc('Mine.'));
    expect(text()).toContain('Mine.');
  });
});

describe('players with write rights', () => {
  const edit = async () => {
    const live = (await stored())!;
    const state = wikiTry(ENTRY, live);
    return { state, save: (body: string) => saveWikiTextForm(state, 'c1', { doc: doc(body) }, live, KEYS, ME) };
  };

  it('go on when a Dungeon Master changed something they do not edit', async () => {
    await form(null).save(doc('First.'), 'Edda');
    const { save } = await edit();
    await form(await stored()).save(doc('First.'), 'Edda the Elder');
    await save('Mine.');
    expect(rows.get(ENTRY)?.payload.title).toBe('Edda the Elder');
    expect(text()).toContain('Mine.');
  });

  it('are asked when the text changed, but not about their own lost answer', async () => {
    await form(null).save(doc('First.'));
    const { save } = await edit();
    h.fail = [{ at: 0, stored: true, error: LOST }];
    await expect(save('Mine.')).rejects.toBe(LOST);
    await save('Mine, longer.');
    expect(text()).toContain('Mine, longer.');
    await form(await stored()).save(doc('Theirs.'));
    await expect(save('Mine again.')).rejects.toBeInstanceOf(WikiChangedError);
  });
});
