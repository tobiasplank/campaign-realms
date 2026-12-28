/**
 * Whereabouts at places kept for DM roles (hiddenWhereabouts.ts, index.ts,
 * reconcileWhereabouts.ts), against a small server in memory that checks
 * versions like the real one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  id: string;
  kind: string;
  visibility: string;
  revision: number;
  updatedAt: string;
  payload: Record<string, unknown>;
  /** Why it can't be opened */
  closed?: string;
}

const { server, RequestError } = vi.hoisted(() => ({
  server: { rows: [] as unknown[], writes: [] as string[], clock: 0, fail: null as null | ((write: string) => unknown), gate: null as null | ((kind: string) => Promise<void>) },
  RequestError: class extends Error {
    readonly status: number;
    constructor(status: number) {
      super('');
      this.status = status;
    }
  },
}));
const rows = () => server.rows as Row[];

vi.mock('../../campaignContent/client', () => {
  const list = () => server.rows as Row[];
  const write = (text: string) => {
    const problem = server.fail?.(text);
    if (problem) throw problem;
    server.writes.push(text);
  };
  const outline = async () => list().map(({ id, kind, visibility }) => ({ id, kind, visibility, rekeyRequired: false }));
  return {
    ContentRequestError: RequestError,
    fetchContentOutline: outline,
    requestContentOutline: outline,
    fetchCampaignContent: async (_campaign: string, kinds: string[]) =>
      list().filter((row) => kinds.includes(row.kind)).map((row) => ({ ...row, rekeyRequired: false, envelope: { keyVersion: 1, revision: row.revision } })),
    openCampaignContent: async (kinds: Record<string, (value: unknown) => { ok: boolean; value?: unknown }>, row: Row) => {
      if (row.closed) return { ok: false, reason: row.closed };
      const parsed = kinds[row.kind](row.payload);
      return parsed.ok ? { ok: true, value: { kind: row.kind, payload: parsed.value }, handle: { id: row.id, revision: row.revision, visibility: row.visibility } } : { ok: false, reason: 'damaged' };
    },
    saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; payload: Record<string, unknown>; id?: string; previous?: { id: string; revision: number } }) => {
      await server.gate?.(input.kind);
      const id = input.previous?.id ?? input.id!;
      const known = list().find((row) => row.id === id);
      if ((known?.revision ?? 0) !== (input.previous?.revision ?? 0)) throw new RequestError(409);
      write(input.kind);
      const row: Row = { id, kind: input.kind, visibility: input.visibility, revision: (known?.revision ?? 0) + 1, updatedAt: String(++server.clock).padStart(6, '0'), payload: input.payload };
      server.rows = [...list().filter((other) => other.id !== id), row];
      return { id, revision: row.revision, visibility: row.visibility };
    },
    deleteCampaignContent: async (_campaign: string, id: string) => {
      write('delete');
      server.rows = list().filter((row) => row.id !== id);
    },
  };
});
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { loadWhereabouts, loadWorldNodes, loadWorldSecrets, saveWhereabouts } from '..';
import { mergeWhereabouts, splitWhereabouts } from '../hiddenWhereabouts';
import { reconcileWhereabouts } from '../reconcileWhereabouts';
import { EMPTY_WHEREABOUTS, parseHiddenWhereabouts, parseWhereabouts, placeOfCharacter, withCharacterPlace, withPartyPlace, type WhereaboutsPayload } from '../whereabouts';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TOWN, LAIR, PARTY, OTHERS, ANNA, BRAM] = [1, 2, 3, 4, 5, 6].map(id);
const me = {} as Identity;
const dm = { keys: { dm: { key: new Uint8Array(32).fill(7), version: 1 } } } as unknown as CampaignKeys;
const player = { keys: {} } as unknown as CampaignKeys;
const memberships = [ANNA, BRAM].map((characterId) => ({ partyId: PARTY, characterId, status: 'active' }));

const put = (rowId: string, kind: string, visibility: string, payload: Record<string, unknown>, more: Partial<Row> = {}) =>
  rows().push({ id: rowId, kind, visibility, revision: 1, updatedAt: String(++server.clock).padStart(6, '0'), payload, ...more });
const place = (rowId: string, visibility: string) => put(rowId, 'world', visibility, { v: 1, title: 'x', type: 'city', parentId: null, summary: '', wikiId: null });
const show = (rowId: string, visibility: string) => void (rows().find((row) => row.id === rowId)!.visibility = visibility);
const seen = async (keys = dm) => (await loadWhereabouts('c', keys, me)).whereabouts;
const save = async (whereabouts: WhereaboutsPayload) => saveWhereabouts('c', whereabouts, await loadWhereabouts('c', dm, me), dm, me);
const playersReceive = () => JSON.stringify(rows().filter((row) => row.visibility !== 'gm').map((row) => row.kind === 'world' ? null : row.payload));
const reconcile = () => reconcileWhereabouts('c', dm, me);

const inLair = withCharacterPlace(withPartyPlace(EMPTY_WHEREABOUTS, PARTY, TOWN), BRAM, LAIR);

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], clock: 0, fail: null, gate: null });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  place(TOWN, 'party');
  place(LAIR, 'gm');
});

describe('stored shapes', () => {
  it('reads the mark of characters apart strictly', () => {
    const base = { v: 1, parties: {}, characters: {} };
    expect(parseWhereabouts({ ...base, apart: [BRAM.toUpperCase()] })).toEqual({ ...base, apart: [BRAM] });
    for (const apart of [[], ['x'], BRAM, [1], null]) expect(parseWhereabouts({ ...base, apart })).toBeNull();
  });

  it('reads the hidden row strictly', () => {
    const value = { v: 1, whereabouts: { parties: { [PARTY]: LAIR }, characters: {} } };
    expect(parseHiddenWhereabouts(value)).toEqual(value);
    for (const wrong of [{ ...value, v: 2 }, { ...value, x: 1 }, { v: 1 }, { v: 1, whereabouts: { parties: {} } }, { v: 1, whereabouts: { ...value.whereabouts, x: 1 } }, { v: 1, whereabouts: { parties: { [PARTY]: 'x' }, characters: {} } }]) {
      expect(parseHiddenWhereabouts(wrong)).toBeNull();
    }
  });

  it('comes back whole after taking apart', () => {
    const { open, hidden } = splitWhereabouts(inLair, null, (place) => (place === LAIR ? 'gm' : 'party'));
    expect(open).toEqual({ v: 1, parties: { [PARTY]: TOWN }, characters: {}, apart: [BRAM] });
    expect(mergeWhereabouts(open, hidden)).toEqual(inLair);
  });

  it('forgets the mark when the character is placed or follows its party again', () => {
    const marked: WhereaboutsPayload = { ...EMPTY_WHEREABOUTS, apart: [BRAM] };
    expect(withCharacterPlace(marked, BRAM, TOWN).apart).toBeUndefined();
    expect(withCharacterPlace(marked, BRAM, null).apart).toBeUndefined();
    expect(withCharacterPlace(marked, ANNA, TOWN).apart).toEqual([BRAM]);
  });
});

describe('saving', () => {
  it('answers with what a new load would find, and the next save goes on from there', async () => {
    let known = await save(inLair);
    const steps = [withCharacterPlace(inLair, BRAM, TOWN), withPartyPlace(inLair, PARTY, LAIR), inLair, EMPTY_WHEREABOUTS];
    for (const step of steps) {
      expect(await loadWhereabouts('c', dm, me)).toMatchObject(known);
      known = await saveWhereabouts('c', step, known, dm, me);
      expect(await seen()).toEqual(step);
    }
  });
});

describe('whereabouts at hidden places', () => {
  it('names them to DM roles only, and no other place instead', async () => {
    await save(withPartyPlace(inLair, OTHERS, LAIR));
    expect(playersReceive()).not.toContain(LAIR);
    expect(await seen()).toEqual(withPartyPlace(inLair, OTHERS, LAIR));
    const theirs = await seen(player);
    expect(placeOfCharacter(ANNA, theirs, memberships)).toBe(TOWN);
    expect(placeOfCharacter(BRAM, theirs, memberships)).toBeNull();
    expect(theirs.parties[OTHERS]).toBeUndefined();
  });

  it('writes the hidden row first and clears it last', async () => {
    await save(inLair);
    expect(server.writes).toEqual(['world_secret', 'whereabouts']);
    server.writes = [];
    await save(withCharacterPlace(inLair, BRAM, TOWN));
    expect(server.writes).toEqual(['whereabouts', 'world_secret']);
    expect(await seen(player)).toEqual(await seen());
  });

  it('follows a character who rejoins its party', async () => {
    await save(inLair);
    await save(withCharacterPlace(await seen(), BRAM, null));
    expect(placeOfCharacter(BRAM, await seen(player), memberships)).toBe(TOWN);
    expect(placeOfCharacter(BRAM, await seen(), memberships)).toBe(TOWN);
  });

  it('takes a hidden place back when another DM moved somebody first', async () => {
    await save(withPartyPlace(EMPTY_WHEREABOUTS, PARTY, TOWN));
    const stale = await loadWhereabouts('c', dm, me);
    await save(withCharacterPlace(await seen(), ANNA, TOWN));
    await expect(saveWhereabouts('c', inLair, stale, dm, me)).rejects.toMatchObject({ status: 409 });
    expect((await seen()).characters).toEqual({ [ANNA]: TOWN });
  });

  it('writes no second row beside one these keys do not open', async () => {
    put(id(90), 'world_secret', 'gm', {}, { closed: 'no-key' });
    await expect(save(inLair)).rejects.toThrow();
    expect(server.writes).toEqual([]);
    await save(withPartyPlace(EMPTY_WHEREABOUTS, PARTY, TOWN));
    expect(server.writes).toEqual(['whereabouts']);
  });

  it('does not take the row for the links of an entry', async () => {
    await save(inLair);
    expect((await loadWorldNodes('c', dm, me)).length).toBe(2);
    expect((await loadWorldSecrets('c', dm, me)).size).toBe(0);
  });
});

describe('bringing whereabouts in line', () => {
  it('follows a place that is hidden and opened up again, once each', async () => {
    show(LAIR, 'party');
    await save(inLair);
    expect(playersReceive()).toContain(LAIR);
    show(LAIR, 'gm');
    expect(await reconcile()).toEqual({ stored: true, failed: false });
    expect(playersReceive()).not.toContain(LAIR);
    expect(await seen()).toEqual(inLair);
    server.writes = [];
    expect(await reconcile()).toEqual({ stored: false, failed: false });
    expect(server.writes).toEqual([]);
    show(LAIR, 'party');
    await reconcile();
    expect(await seen(player)).toEqual(inLair);
  });

  it('removes older rows that still name a hidden place', async () => {
    put(id(80), 'whereabouts', 'party', { v: 1, parties: { [PARTY]: LAIR }, characters: {} });
    put(id(81), 'whereabouts', 'party', { v: 1, parties: { [PARTY]: TOWN }, characters: {} });
    await reconcile();
    expect(playersReceive()).not.toContain(LAIR);
    expect((await seen()).parties).toEqual({ [PARTY]: TOWN });
  });

  it('says when it could not store, and loses nothing', async () => {
    show(LAIR, 'party');
    await save(inLair);
    show(LAIR, 'gm');
    server.fail = (write) => (write === 'whereabouts' ? new RequestError(403) : null);
    expect(await reconcile()).toEqual({ stored: false, failed: true });
    server.fail = null;
    expect(await seen()).toEqual(inLair);
    expect(await reconcile()).toEqual({ stored: true, failed: false });
    expect(playersReceive()).not.toContain(LAIR);
  });

  it('keeps the mark while the hidden row may be closed to these keys', async () => {
    await save(inLair);
    rows().find((row) => row.kind === 'world_secret')!.closed = 'no-key';
    server.writes = [];
    await reconcile();
    expect(server.writes).toEqual([]);
    expect(placeOfCharacter(BRAM, await seen(player), memberships)).toBeNull();
  });

  it('loses no place that is opened again while another DM still hides it', async () => {
    show(LAIR, 'party');
    await save(inLair);
    show(LAIR, 'gm');
    server.gate = async (kind) => {
      if (kind !== 'whereabouts') return;
      server.gate = null;
      show(LAIR, 'party');
      await reconcile();
    };
    await reconcile();
    await reconcile();
    expect(await seen()).toEqual(inLair);
    expect(await seen(player)).toEqual(inLair);
  });
});
