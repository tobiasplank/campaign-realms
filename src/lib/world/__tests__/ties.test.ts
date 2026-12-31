import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestError, server, type Row } from './contentServer';

vi.mock('../../campaignContent/client', async () => (await import('./contentServer')).contentClient);
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { deleteWorldNode, loadWorldNodes, saveWorldNode, type WorldNode, type WorldNodeInput } from '..';
import { reconcileWorldLinks } from '../reconcileLinks';
import { reconcileWorldTies } from '../reconcileTies';
import { loadCharacterTies } from '../tieRows';
import { saveCharacterTies, storeTies } from '../tieSaving';
import { cleanTies, hiddenRanks, mirrorOf, NO_TIES, parseWorldTies, splitTies, tiesOf, tiesRowId, TIE_LIMITS, type TieBearer, type WorldTies } from '../ties';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CITY, PORT, LAIR, GUILD, CROWN, CULT, SMITH, HERO] = [1, 2, 3, 4, 5, 6, 7, 8].map(id);
const TYPES: Record<string, string> = { [CITY]: 'city', [PORT]: 'city', [LAIR]: 'building', [GUILD]: 'organization', [CROWN]: 'organization', [CULT]: 'organization', [SMITH]: 'person' };
const typeOf = (target: string) => TYPES[target];
const ties = (more: Partial<WorldTies>): WorldTies => ({ ...NO_TIES, ...more });

describe('a row of ties', () => {
  const of = { kind: 'world', id: GUILD };
  it('is read with everything it can hold', () => {
    const payload = { v: 1, of, places: [CITY, PORT], seat: PORT, partOf: CROWN, member: [{ id: CROWN, rank: 'Voice', secret: true }], ranks: ['Master', 'Hand'], shownRanks: ['Hand'] };
    expect(parseWorldTies(payload)).toEqual(payload);
    expect(parseWorldTies({ v: 1, of: { kind: 'character', id: HERO.toUpperCase() } })).toEqual({ v: 1, of: { kind: 'character', id: HERO } });
  });

  it.each<[string, object]>([
    ['an unknown field', { later: 1 }],
    ['another version', { v: 2 }],
    ['an unknown owner', { of: { kind: 'party', id: GUILD } }],
    ['more about the owner', { of: { ...of, name: 'x' } }],
    ['an empty list', { places: [] }],
    ['a place twice', { places: [CITY, CITY.toUpperCase()] }],
    ['no id', { places: ['city'] }],
    ['too many places', { places: Array.from({ length: TIE_LIMITS.places + 1 }, (_, n) => id(100 + n)) }],
    ['a seat that is none of the places', { places: [CITY], seat: PORT }],
    ['a shown rank it does not have', { ranks: ['Master'], shownRanks: ['Hand'] }],
    ['a rank with spaces around it', { ranks: [' Master'] }],
    ['a rank that is too long', { member: [{ id: CROWN, rank: 'x'.repeat(TIE_LIMITS.rank + 1) }] }],
    ['a secret that is not said clearly', { member: [{ id: CROWN, secret: false }] }],
    ['a rank twice', { ranks: ['Master', 'Master'] }],
  ])('is refused with %s', (_what, wrong) => {
    expect(parseWorldTies({ v: 1, of, ...wrong })).toBeNull();
  });

  it('is made from what a form holds without anything it would refuse', () => {
    expect(cleanTies({ places: [CITY, CITY, GUILD], seat: PORT, partOf: GUILD, member: [{ id: CROWN, rank: '  ' }, { id: CROWN, rank: 'Voice' }], ranks: ['Master', ' Master ', ''] }, GUILD)).toEqual(
      ties({ places: [CITY], member: [{ id: CROWN }], ranks: ['Master'] }),
    );
  });
});

describe('entries from before ties', () => {
  it('are at a place, below an organization or members of one', () => {
    expect(tiesOf([], 'organization', CITY, typeOf)).toEqual(ties({ places: [CITY], seat: CITY }));
    expect(tiesOf([], 'organization', CROWN, typeOf)).toEqual(ties({ partOf: CROWN }));
    expect(tiesOf([], 'person', CITY, typeOf)).toEqual(ties({ places: [CITY] }));
    expect(tiesOf([], 'person', GUILD, typeOf)).toEqual(ties({ member: [{ id: GUILD }] }));
    expect(tiesOf([], 'person', SMITH, typeOf)).toEqual(NO_TIES);
    expect(tiesOf([], 'building', GUILD, typeOf)).toEqual(NO_TIES);
  });

  it('keep the link older releases read, and it adds nothing to the rows', () => {
    for (const [type, known] of [
      ['organization', ties({ places: [CITY, PORT], seat: PORT, partOf: CROWN })],
      ['organization', ties({ places: [CITY, PORT] })],
      ['organization', ties({ partOf: CROWN })],
      ['person', ties({ places: [CITY], member: [{ id: GUILD, rank: 'Smith' }] })],
      ['person', ties({ member: [{ id: CULT, secret: true }, { id: GUILD }] })],
    ] as const) {
      const mirror = mirrorOf(known, null);
      expect(mirror).not.toBeNull();
      expect(tiesOf([known], type, mirror, typeOf)).toEqual(known);
    }
  });

  it('never name a secret membership, and keep a link that is no tie while there is none', () => {
    expect(mirrorOf(ties({ member: [{ id: CULT, secret: true }] }), { parentId: CULT, ties: ties({ member: [{ id: CULT }] }) })).toBeNull();
    expect(mirrorOf(NO_TIES, { parentId: SMITH, ties: NO_TIES })).toBe(SMITH);
    expect(mirrorOf(NO_TIES, { parentId: CITY, ties: ties({ places: [CITY] }) })).toBeNull();
  });
});

describe('who reads which tie', () => {
  const all = ties({ places: [CITY, LAIR], seat: LAIR, partOf: CULT, member: [{ id: GUILD, rank: 'Smith' }, { id: CROWN, secret: true }, { id: CULT }], ranks: ['Master'] });
  const readers = (target: string) => (target === LAIR || target === CULT ? 'gm' : 'party');

  it('keeps hidden targets and secrets apart, and tells members of no seat they must not know', () => {
    const { open, hidden } = splitTies('party', all, null, readers);
    expect(open).toEqual(ties({ places: [CITY], member: [{ id: GUILD, rank: 'Smith' }], ranks: ['Master'] }));
    expect(hidden).toEqual(ties({ places: [LAIR], seat: LAIR, partOf: CULT, member: [{ id: CROWN, secret: true }, { id: CULT }] }));
  });

  it('gives everything of an entry for DM roles to them', () => {
    expect(splitTies('gm', all, null, () => 'party')).toEqual({ open: NO_TIES, hidden: { ...all, shownRanks: all.ranks } });
  });

  it('leaves a target nobody finds where it was', () => {
    const lost = ties({ places: [CITY] });
    expect(splitTies('party', lost, lost, () => undefined).open).toEqual(lost);
    expect(splitTies('party', lost, null, () => undefined).hidden).toEqual(lost);
  });
});

describe('storing ties', () => {
  const me = {} as Identity;
  const dm = { keys: { dm: { key: new Uint8Array(32).fill(1), version: 1 } } } as unknown as CampaignKeys;
  const player = { keys: {} } as unknown as CampaignKeys;
  const rows = () => server.rows as Row[];
  const put = (row: Partial<Row> & Pick<Row, 'id' | 'kind' | 'visibility'>, payload: Record<string, unknown>) => server.rows.push({ revision: 1, updatedAt: String(++server.clock).padStart(6, '0'), payload, ...row });
  const entry = (nodeId: string, visibility = 'party', parentId: string | null = null) => put({ id: nodeId, kind: 'world', visibility }, { v: 1, title: `Entry ${nodeId.slice(-1)}`, type: TYPES[nodeId], parentId, summary: '', wikiId: null });
  const load = async (nodeId: string, keys = dm): Promise<WorldNode> => {
    server.dm = keys === dm;
    const node = (await loadWorldNodes('c', keys, me)).find((item) => item.id === nodeId)!;
    server.dm = true;
    return node;
  };
  const save = async (nodeId: string, wanted: Partial<WorldTies>, more: Partial<WorldNodeInput> = {}) => {
    const node = await load(nodeId);
    await saveWorldNode({ campaignId: 'c', ...node.payload, visibility: node.visibility as 'party' | 'gm', ties: ties(wanted), ...more }, node, dm, me);
  };
  /** Everything the server gives players: contents, versions and times */
  const playersReceive = () => JSON.stringify(rows().filter((row) => row.visibility !== 'gm'));
  const ofKind = (kind: string, visibility: string) => rows().filter((row) => row.kind === kind && row.visibility === visibility);
  const openTo = (rowId: string, visibility: string) => void (rows().find((row) => row.id === rowId)!.visibility = visibility);

  beforeEach(() => {
    Object.assign(server, { rows: [], writes: [], clock: 0, dm: true, fail: null });
    const kept = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const open of [CITY, PORT, GUILD, CROWN, SMITH]) entry(open);
    for (const hidden of [LAIR, CULT]) entry(hidden, 'gm');
  });

  it('gives all members the open ones and DM roles all', async () => {
    const wanted = { places: [CITY, LAIR], member: [{ id: GUILD, rank: 'Smith' }, { id: CROWN, secret: true as const }] };
    await save(SMITH, wanted);
    expect((await load(SMITH)).ties).toEqual({ ...ties(wanted), places: expect.toSatisfy((list: string[]) => list.toSorted().join() === [CITY, LAIR].join()), member: expect.toSatisfy((list: unknown[]) => list.length === 2) });
    expect((await load(SMITH, player)).ties).toEqual(ties({ places: [CITY], member: [{ id: GUILD, rank: 'Smith' }] }));
    expect(playersReceive()).not.toMatch(new RegExp(LAIR));
  });

  it('changes nothing players receive when only something secret changes: no content, no version, no time, no count', async () => {
    await save(SMITH, { places: [CITY], member: [{ id: GUILD, rank: 'Smith' }] });
    const before = playersReceive();
    await save(SMITH, { places: [CITY], member: [{ id: GUILD, rank: 'Smith' }, { id: CROWN, secret: true }] });
    await save(SMITH, { places: [CITY, LAIR], member: [{ id: GUILD, rank: 'Smith' }, { id: CULT }] });
    await save(SMITH, { places: [CITY], member: [{ id: GUILD, rank: 'Smith' }] });
    expect(playersReceive()).toBe(before);
    expect(ofKind('world_ties', 'gm')).toHaveLength(1);
  });

  it('asks DM roles for the key of a new row, so nobody else works out its id', async () => {
    await save(SMITH, { member: [{ id: CULT }] });
    const [row] = ofKind('world_ties', 'gm');
    expect(row.id).toBe(await tiesRowId('c', { kind: 'world', id: SMITH }, 'gm', new Uint8Array(32).fill(1)));
    expect(row.id).not.toBe(await tiesRowId('c', { kind: 'world', id: SMITH }, 'gm', new Uint8Array(32).fill(2)));
  });

  it('writes no row where the entry itself says it all', async () => {
    await save(SMITH, { places: [CITY] });
    expect(ofKind('world_ties', 'party')).toEqual([]);
    expect((await load(SMITH)).payload.parentId).toBe(CITY);
    expect((await load(SMITH, player)).ties).toEqual(ties({ places: [CITY] }));
  });

  it('forgets what is removed', async () => {
    await save(GUILD, { places: [CITY, PORT], seat: CITY, partOf: CROWN, ranks: ['Master', 'Hand'] });
    await save(GUILD, { places: [PORT] });
    for (const keys of [dm, player]) expect((await load(GUILD, keys)).ties).toEqual(ties({ places: [PORT] }));
    await save(GUILD, {});
    for (const keys of [dm, player]) expect((await load(GUILD, keys)).ties).toEqual(NO_TIES);
  });

  it('follows an entry that is hidden or opened, and a type without ties', async () => {
    await save(GUILD, { places: [CITY, PORT], seat: PORT });
    await save(GUILD, { places: [CITY, PORT], seat: PORT }, { visibility: 'gm' });
    expect(ofKind('world_ties', 'party')).toEqual([]);
    expect((await load(GUILD)).ties).toEqual(ties({ places: [CITY, PORT], seat: PORT }));
    // Without `ties`, as pickers store it
    const node = await load(GUILD);
    server.writes = [];
    await saveWorldNode({ campaignId: 'c', ...node.payload, visibility: 'party' }, node, dm, me);
    expect(server.writes[0]).toBe('world');
    expect((await load(GUILD, player)).ties).toEqual(ties({ places: [CITY, PORT], seat: PORT }));
    await save(GUILD, {}, { type: 'city', parentId: CITY });
    expect((await load(GUILD)).ties).toBeUndefined();
    expect(playersReceive()).not.toContain('"seat"');
  });

  it('moves ties when what they name is hidden and brings them back, except secrets', async () => {
    await save(SMITH, { places: [CITY], member: [{ id: GUILD, rank: 'Smith' }, { id: CROWN, secret: true }] });
    await save(GUILD, { partOf: CROWN, ranks: ['Smith'] });
    const run = () => reconcileWorldTies('c', dm, me);
    expect(await run()).toEqual({ stored: 0, failed: [] });
    openTo(GUILD, 'gm');
    openTo(CITY, 'gm');
    await reconcileWorldLinks('c', dm, me);
    expect(await run()).toEqual({ stored: 2, failed: [] });
    expect(await run()).toEqual({ stored: 0, failed: [] });
    const received = rows().filter((row) => row.visibility !== 'gm').map((row) => JSON.stringify(row.payload)).join();
    for (const hidden of [GUILD, CITY, CROWN]) expect(received).not.toContain(hidden);
    openTo(GUILD, 'party');
    openTo(CITY, 'party');
    await reconcileWorldLinks('c', dm, me);
    await run();
    expect((await load(SMITH, player)).ties).toEqual(ties({ places: [CITY], member: [{ id: GUILD, rank: 'Smith' }] }));
    expect((await load(SMITH)).ties?.member).toContainEqual({ id: CROWN, secret: true });
    expect((await load(GUILD, player)).ties).toEqual(ties({ partOf: CROWN, ranks: ['Smith'] }));
  });

  it.each<[string, string, Partial<WorldTies>, Partial<WorldTies>]>([
    ['a hidden seat before open places', GUILD, { places: [CITY, PORT] }, { places: [LAIR, CITY, PORT], seat: LAIR }],
    ['a hidden organization above one with open places', GUILD, { places: [CITY] }, { places: [CITY], partOf: CULT }],
    ['a hidden place before the organization above', GUILD, { partOf: CROWN }, { places: [LAIR], seat: LAIR, partOf: CROWN }],
    ['a hidden place before an open membership', SMITH, { member: [{ id: GUILD }] }, { places: [LAIR], member: [{ id: GUILD }] }],
    ['a secret membership before an open one', SMITH, { member: [{ id: GUILD }] }, { member: [{ id: CROWN, secret: true }, { id: GUILD }] }],
    ['a hidden organization before an open one', SMITH, { member: [{ id: GUILD }] }, { member: [{ id: CULT }, { id: GUILD }] }],
    ['nothing open at all', SMITH, {}, { places: [LAIR], member: [{ id: CULT }] }],
  ])('gives members exactly what they would get without it: %s', async (_what, of, openOnes, all) => {
    await save(of, openOnes);
    const without = playersReceive();
    // Added later: not even a version or a time tells of it
    await save(of, all);
    expect(playersReceive()).toBe(without);
    expect((await load(of)).ties?.places).toHaveLength(all.places?.length ?? 0);
    // Taken away again
    await save(of, openOnes);
    expect(playersReceive()).toBe(without);
    // Stored at once: the same content
    const contents = () => rows().filter((row) => row.visibility !== 'gm' && JSON.stringify(row.payload).includes(of)).map((row) => JSON.stringify(row.payload)).toSorted();
    const expected = contents();
    server.rows = rows().filter((row) => row.kind === 'world' && row.id !== of);
    entry(of);
    await save(of, all);
    expect(contents()).toEqual(expected);
    expect((await load(of, player)).payload.parentId).toBe(((await load(of, player)).ties?.places[0] ?? openOnes.partOf ?? openOnes.member?.[0].id) ?? null);
  });

  it('names the next open one when the first is hidden later, and the first again when it is opened', async () => {
    await save(GUILD, { places: [CITY, PORT], seat: CITY, partOf: CROWN });
    await save(SMITH, { places: [CITY], member: [{ id: GUILD }] });
    const both = async () => [(await load(GUILD, player)).payload.parentId, (await load(SMITH, player)).payload.parentId];
    const run = async () => {
      await reconcileWorldLinks('c', dm, me);
      await reconcileWorldTies('c', dm, me);
    };
    openTo(CITY, 'gm');
    await run();
    expect(await both()).toEqual([PORT, GUILD]);
    const settled = JSON.stringify(rows());
    await run();
    expect(JSON.stringify(rows())).toBe(settled);
    expect((await load(GUILD)).ties).toMatchObject({ seat: CITY, partOf: CROWN });
    openTo(CITY, 'party');
    await run();
    expect(await both()).toEqual([CITY, CITY]);
  });

  describe('ranks', () => {
    const withRanks = async (ranks: string[], bearers: TieBearer[]) => {
      const node = await load(GUILD);
      await saveWorldNode({ campaignId: 'c', ...node.payload, visibility: node.visibility as 'party' | 'gm', ties: { ...node.ties!, ranks } }, node, dm, me, { isHiddenRank: hiddenRanks(node, bearers) });
    };
    const hand: TieBearer = { visibility: 'party', ties: ties({ member: [{ id: GUILD, rank: 'Hand' }] }) };
    const spy: TieBearer = { visibility: 'party', ties: ties({ member: [{ id: GUILD, rank: 'Spy', secret: true }] }) };
    const read = async (keys = dm) => (await load(GUILD, keys)).ties?.ranks;

    it('nobody bears openly stay with DM roles, in their order', async () => {
      await withRanks(['Master', 'Spy', 'Hand'], [hand, spy]);
      expect(await read()).toEqual(['Master', 'Spy', 'Hand']);
      expect(await read(player)).toEqual(['Master', 'Hand']);
      expect(playersReceive()).not.toContain('Spy');
      // Moved, borne by a hidden person instead, or by nobody any more: members notice nothing
      const before = playersReceive();
      await withRanks(['Spy', 'Master', 'Hand'], [hand, { ...spy, visibility: 'gm', ties: ties({ member: [{ id: GUILD, rank: 'Spy' }] }) }]);
      await withRanks(['Spy', 'Master', 'Hand'], [hand]);
      expect(playersReceive()).toBe(before);
      expect(await read()).toEqual(['Spy', 'Master', 'Hand']);
    });

    it('are opened once somebody bears them openly, and stay where members read them already', async () => {
      await withRanks(['Master', 'Spy'], [spy]);
      await save(SMITH, { member: [{ id: GUILD, rank: 'Spy' }] });
      await reconcileWorldTies('c', dm, me);
      expect(await read(player)).toEqual(['Master', 'Spy']);
      const before = playersReceive();
      await withRanks(['Master', 'Spy'], [spy]);
      expect(playersReceive()).toBe(before);
    });

    it('survive a save that stops half way while they are opened', async () => {
      await withRanks(['Master', 'Spy'], [spy]);
      server.fail = () => new Error('offline');
      await expect(withRanks(['Master', 'Spy'], [{ ...spy, ties: hand.ties }, { visibility: 'party', ties: ties({ member: [{ id: GUILD, rank: 'Spy' }] }) }])).rejects.toThrow('offline');
      server.fail = null;
      expect(await read()).toEqual(['Master', 'Spy']);
    });

    it('of an organization that is opened stay with DM roles while the caller names none, until somebody is seen to bear them openly', async () => {
      openTo(GUILD, 'gm');
      await withRanks(['Master', 'Spy', 'Hand'], []);
      await save(SMITH, { member: [{ id: GUILD, rank: 'Hand' }] });
      const node = await load(GUILD);
      await saveWorldNode({ campaignId: 'c', ...node.payload, visibility: 'party', ties: node.ties }, node, dm, me);
      expect(await read(player)).toEqual([]);
      expect(playersReceive()).not.toMatch(/Spy|Master/);
      await reconcileWorldTies('c', dm, me);
      expect(await read(player)).toEqual(['Hand']);
      expect(await read()).toEqual(['Master', 'Spy', 'Hand']);
    });

    it('follow what a DM says of them, both ways, and stay so', async () => {
      const mark = async (marks: [string, boolean][]) => {
        const node = await load(GUILD);
        await saveWorldNode({ campaignId: 'c', ...node.payload, visibility: 'party', ties: node.ties }, node, dm, me, { isHiddenRank: hiddenRanks(node, []), rankMarks: new Map(marks) });
        await reconcileWorldTies('c', dm, me);
      };
      await withRanks(['Master', 'Hand'], []);
      expect(await read(player)).toEqual(['Master', 'Hand']);
      await mark([['Hand', true]]);
      expect(await read(player)).toEqual(['Master']);
      expect(playersReceive()).not.toContain('Hand');
      await mark([]);
      expect(await read(player)).toEqual(['Master']);
      expect(await read()).toEqual(['Master', 'Hand']);
      await mark([['Hand', false]]);
      expect(await read(player)).toEqual(['Master', 'Hand']);
    });

    describe('kept back by a DM although nobody bears them', () => {
      const store = async (visibility: 'party' | 'gm', marks: [string, boolean][] = []) => {
        const node = await load(GUILD);
        await saveWorldNode({ campaignId: 'c', ...node.payload, visibility, ties: node.ties }, node, dm, me, { isHiddenRank: hiddenRanks(node, []), rankMarks: new Map(marks) });
        const settled = JSON.stringify(rows());
        await reconcileWorldTies('c', dm, me);
        expect(JSON.stringify(rows())).toBe(settled);
      };
      const isKept = async (rank: string) => hiddenRanks(await load(GUILD), [])(rank);

      it('stay so when the organization is hidden and opened again', async () => {
        await withRanks(['Master', 'Hand', 'Spy'], []);
        await store('party', [['Spy', true]]);
        await store('gm');
        expect(playersReceive()).not.toMatch(/Master|Hand|Spy/);
        // Something else is changed meanwhile, also by a caller who names no ranks
        const node = await load(GUILD);
        await saveWorldNode({ campaignId: 'c', ...node.payload, summary: 'Changed', visibility: 'gm' }, node, dm, me);
        expect([await isKept('Master'), await isKept('Spy')]).toEqual([false, true]);
        await store('party');
        expect(await read(player)).toEqual(['Master', 'Hand']);
        expect(playersReceive()).not.toContain('Spy');
        expect([await read(), await isKept('Spy')]).toEqual([['Master', 'Hand', 'Spy'], true]);
      });

      it('can be marked and opened while the organization is hidden', async () => {
        await withRanks(['Master', 'Hand', 'Spy'], []);
        await store('gm', [['Spy', true], ['Hand', true]]);
        await store('party', [['Hand', false]]);
        expect(await read(player)).toEqual(['Master', 'Hand']);
      });

      it('are all of them where the row says nothing about it', async () => {
        await withRanks(['Master', 'Spy'], []);
        await store('gm');
        for (const row of server.rows as Row[]) if (row.kind === 'world_ties') delete (row.payload as { shownRanks?: unknown }).shownRanks;
        expect(await isKept('Master')).toBe(true);
        await store('party');
        expect(await read(player)).toEqual([]);
        await store('party', [['Master', false]]);
        expect(await read(player)).toEqual(['Master']);
      });

      it('are told apart after a save that stopped before the organization was hidden', async () => {
        await withRanks(['Master', 'Spy'], []);
        await store('party', [['Spy', true]]);
        const node = await load(GUILD);
        const { split, rows: tieRows } = { split: { open: NO_TIES, hidden: { ...node.ties!, shownRanks: ['Master'] } }, rows: node.tieRows };
        await storeTies({ campaignId: 'c', of: { kind: 'world', id: GUILD }, split, rows: tieRows, hidden: true }, dm, me);
        await reconcileWorldTies('c', dm, me);
        expect(await read(player)).toEqual(['Master']);
        expect(await read()).toEqual(['Master', 'Spy']);
      });
    });

    it('of a new organization can be marked before it is stored', async () => {
      const made = await saveWorldNode({ campaignId: 'c', title: 'Watch', type: 'organization', parentId: null, visibility: 'party', ties: ties({ ranks: ['Captain', 'Spy'] }) }, null, dm, me, { rankMarks: new Map([['Spy', true]]) });
      expect((await load(made, player)).ties?.ranks).toEqual(['Captain']);
      expect((await load(made)).ties?.ranks).toEqual(['Captain', 'Spy']);
    });

    it('of an organization that is opened as a whole are open, except those borne in secret', async () => {
      openTo(GUILD, 'gm');
      await withRanks(['Master', 'Spy', 'Hand'], []);
      const node = await load(GUILD);
      await saveWorldNode({ campaignId: 'c', ...node.payload, visibility: 'party', ties: node.ties }, node, dm, me, { isHiddenRank: hiddenRanks(node, [spy]) });
      expect(await read(player)).toEqual(['Master', 'Hand']);
      expect(await read()).toEqual(['Master', 'Spy', 'Hand']);
    });
  });

  it('loses nothing when a save stops half way, and the next run finishes it', async () => {
    await save(SMITH, { member: [{ id: GUILD, rank: 'Smith' }, { id: CROWN }] });
    const all = (await load(SMITH)).ties;
    // The first write goes through, every other does not
    let left = 1;
    server.fail = () => (left-- > 0 ? null : new Error('offline'));
    await expect(save(SMITH, { member: [{ id: GUILD, rank: 'Smith', secret: true }, { id: CROWN }] })).rejects.toThrow('offline');
    server.fail = null;
    expect((await load(SMITH)).ties?.member.map((entry) => entry.id).toSorted()).toEqual(all?.member.map((entry) => entry.id).toSorted());
    await reconcileWorldTies('c', dm, me);
    expect((await load(SMITH)).ties?.member).toContainEqual({ id: GUILD, rank: 'Smith', secret: true });
    expect(rows().filter((row) => row.visibility !== 'gm' && row.kind !== 'world').map((row) => JSON.stringify(row.payload)).join()).not.toContain(GUILD);
    expect((await load(SMITH, player)).payload.parentId).not.toBe(GUILD);
  });

  it('takes a secret back when another DM changed the open row meanwhile', async () => {
    await save(SMITH, { member: [{ id: GUILD, rank: 'Smith' }, { id: CROWN }] });
    const stale = await load(SMITH);
    await save(SMITH, { member: [{ id: GUILD, rank: 'Master smith' }] });
    await expect(saveWorldNode({ campaignId: 'c', ...stale.payload, visibility: 'party', ties: ties({ member: [{ id: GUILD, secret: true }] }) }, stale, dm, me)).rejects.toBeInstanceOf(RequestError);
    expect((await load(SMITH)).ties).toEqual(ties({ member: [{ id: GUILD, rank: 'Master smith' }] }));
  });

  it('knows player characters as members, also secret ones', async () => {
    const readers = (target: string) => (target === CULT ? 'gm' : 'party');
    await saveCharacterTies('c', HERO, ties({ member: [{ id: GUILD, rank: 'Hand' }, { id: CULT }] }), undefined, readers, dm, me);
    expect((await loadCharacterTies('c', dm, me)).get(HERO)?.ties.member).toHaveLength(2);
    server.dm = false;
    expect((await loadCharacterTies('c', player, me)).get(HERO)?.ties).toEqual(ties({ member: [{ id: GUILD, rank: 'Hand' }] }));
    server.dm = true;
    openTo(GUILD, 'gm');
    expect(await reconcileWorldTies('c', dm, me)).toEqual({ stored: 1, failed: [] });
    expect(playersReceive()).not.toMatch(new RegExp(`"member":.*${GUILD}`));
  });

  it('removes the rows with the entry', async () => {
    await save(SMITH, { member: [{ id: GUILD, rank: 'Smith' }, { id: CULT }] });
    await deleteWorldNode('c', await load(SMITH));
    expect(rows().filter((row) => row.kind === 'world_ties')).toEqual([]);
  });
});
