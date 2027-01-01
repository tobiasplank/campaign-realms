/** Storing figures in DM browsers against a server that keeps the rules of save_map_board; keys and sealing are real */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../campaign/keys';
import type { Identity } from '../../../crypto/identity';
import type { OpenMap } from '../../marksStore';
import type { GroupFog } from '../../fog/store';
import type { SealedFog } from '../../fog/wire';
import type { FigureChange } from '../changes';
import type { Figure } from '../figure';
import type { SaveFigures } from '../wire';

interface Row { iv: string; ciphertext: string }
interface Move extends Row { id: string; character: string; key: number; at: string }
const server = vi.hoisted(() => ({
  board: null as (Row & { id: string; revision: number }) | null,
  copies: new Map<string, Row & { key: number; revision: number; moves: Move[] }>(),
  /** Revision of the fog by view, and the one its copy was made for */
  fogs: new Map<string, { revision: number; made: number | null }>(),
  heads: new Map<string, unknown>(),
  dropped: [] as string[],
  sent: [] as SaveFigures[],
  alone: 0,
  /** Happens right before the next save arrives */
  before: [] as (() => Promise<unknown> | void)[],
  npcs: [] as { id: string; revealed: boolean; name: string | null }[],
  pcs: [] as string[],
  memberships: [] as { partyId: string; characterId: string; status: string }[],
  count: 100,
}));
const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const conflict = async () => new (await import('../../fog/client')).FogRequestError(409, '');

vi.mock('../client', () => ({
  fetchBoard: async () => ({ board: server.board && { ...server.board }, copies: server.board ? [...server.copies].map(([sheet, row]) => ({ sheet, ...row, moves: [...row.moves], shut: server.fogs.has(sheet) && server.fogs.get(sheet)?.revision !== server.fogs.get(sheet)?.made })) : [] }),
  sendFigures: async (_: string, step: SaveFigures) => {
    await server.before.shift()?.();
    const { board, copies, taken, fog, dropMoves, mapId } = step;
    const moves = (sheet: string) => server.copies.get(sheet)?.moves ?? [];
    if (!taken.every(({ sheet, move }) => moves(sheet).some((one) => one.id === move))) throw await conflict();
    const left = (sheet: string) => moves(sheet).some((one) => !taken.some(({ move }) => move === one.id));
    if (fog && !dropMoves && left(mapId)) throw await conflict();
    const fogs = new Map(server.fogs);
    for (const { view, revision } of fog ?? []) {
      if ((fogs.get(view)?.revision ?? 0) + 1 !== revision) throw await conflict();
      fogs.set(view, { revision, made: fogs.get(view)?.made ?? null });
    }
    if ((server.board?.revision ?? 0) + 1 !== board.revision || (server.board && server.board.id !== board.id)) throw await conflict();
    const wanted = fogs.size > 0 ? [...fogs.keys()] : [mapId];
    if (JSON.stringify(copies.map(({ sheet }) => sheet).sort()) !== JSON.stringify(wanted.sort())) throw await conflict();
    for (const { sheet, fog: revision, seen } of copies) {
      if ((fogs.get(sheet)?.revision ?? null) !== revision) throw await conflict();
      if (seen === null && !server.copies.has(sheet)) throw await conflict();
      if (seen && !('iv' in seen) && !dropMoves && left(sheet)) throw await conflict();
    }
    if (fog && server.fogs.size === 0) server.copies.delete(mapId);
    server.fogs = fogs;
    for (const [, row] of server.copies) row.moves = row.moves.filter((one) => !taken.some(({ move }) => move === one.id));
    for (const { sheet, fog: revision, seen } of copies) {
      if (seen && 'iv' in seen) server.copies.set(sheet, { ...seen, key: Number(seen.key), revision: (server.copies.get(sheet)?.revision ?? 0) + 1, moves: moves(sheet) } as never);
      else if (seen) server.copies.delete(sheet);
      if (revision !== null) server.fogs.set(sheet, { revision, made: server.copies.has(sheet) ? revision : null });
    }
    server.board = { ...board };
    server.sent.push(step);
  },
}));
vi.mock('../../fog/client', async (original) => ({
  ...(await original<object>()),
  sendFogs: async (_: string, __: string, groups: SealedFog[]) => {
    server.alone += 1;
    for (const { view, revision } of groups) server.fogs.set(view, { revision, made: server.fogs.get(view)?.made ?? null });
  },
}));
vi.mock('../../../campaignContent/unlocks', () => ({ fetchUnlockRecipients: async () => ({ characters: server.pcs.map((characterId) => ({ characterId, ownerId: characterId })), memberships: [...server.memberships], publicKeys: [] }) }));
vi.mock('../../../npcs/client', () => ({
  fetchNpcs: async () => ({ records: server.npcs.map(({ id: npc, revealed, name }) => ({ id: npc, settings: { revealed }, name })) }),
  openNpcSection: async ({ name }: { name: string | null }) => (name === null ? { ok: false, reason: 'locked' } : { ok: true, value: { name } }),
}));
vi.mock('../../../campaignContent/client', async (original) => ({
  ...(await original<object>()),
  saveCampaignContent: async (_: unknown, { payload }: { payload: unknown }) => {
    const head = id((server.count += 1));
    server.heads.set(head, payload);
    return { id: head };
  },
  deleteCampaignContent: async (_: string, head: string) => void (server.heads.delete(head), server.dropped.push(head)),
  fetchCampaignContent: async () => [...server.heads].map(([head, payload]) => ({ id: head, payload })),
  requestContentRow: async () => null,
  openCampaignContent: async (_: unknown, { payload }: { payload: unknown }) => ({ ok: true, value: { payload } }),
}));

const { storeFigures, storeStroke, FiguresFullError, FiguresUnreadableError } = await import('../step');
const { openCopy, sealMove } = await import('../seal');
const { coveredMask, withShape } = await import('../../fog/mask');
const { onCopy } = await import('../moves');

const access = { campaignId: id(1), keys: {} as CampaignKeys, identity: {} as Identity };
const [MAP, A, B, PARTY_A, PARTY_B, MIRA, TOM, NPC] = [2, 3, 4, 5, 6, 7, 8, 9].map(id);
const picture = { key: Buffer.alloc(32, 1).toString('base64'), width: 1024, height: 512 };
const shift = { x: 3, y: 1 };
const mark = (name: string) => name.padEnd(16, '_');
const figure = (name: string, x: number, more: Partial<Figure> = {}): Figure => ({ id: mark(name), of: { kind: 'marker', name }, size: 'medium', spot: mark(`s-${name}`), x, y: 200, ...more });
const mira = (x: number) => figure('mira', x, { of: { kind: 'character', id: MIRA } });
const place = (...figures: Figure[]) => ({ do: 'place', figures }) as const;
const to = (name: string, x: number, spot = 'later') => ({ do: 'move', spot: mark(spot), to: [{ id: mark(name), x, y: 200 }] }) as const;

/** Uncovered from the left up to here */
const world = { fogs: [] as GroupFog[], fogged: false, locked: [] as string[] };
const viewKey = (view: string) => Buffer.alloc(32, view === A ? 11 : 12).toString('base64');
const fogOf = (view: string, revision: number, upTo: number): GroupFog => {
  const stored = upTo > 0 ? withShape(coveredMask(picture), { kind: 'box', from: { x: 0, y: 0 }, to: { x: upTo, y: 512 } }, true) : coveredMask(picture);
  return { view, group: `p:${view === A ? PARTY_A : PARTY_B}`, revision, fog: { stored }, head: { payload: { v: 1, first: 0, keys: [viewKey(view)] } } } as unknown as GroupFog;
};
const openMap = () => ({ id: MAP, map: { payload: { picture, ...(world.fogged ? { fog: { shift } } : {}) } } }) as unknown as OpenMap;
const source = { mapId: MAP, map: async () => openMap(), groups: async () => ({ fogs: world.fogs, locked: world.locked }) };
const save = (...changes: FigureChange[]) => storeFigures(access, source, changes);
/** What the page of the fog does with one step for these groups */
async function stroke(...after: GroupFog[]): Promise<void> {
  world.fogged = true;
  await storeStroke(access, source, openMap(), after.map(({ view, revision }) => ({ view, revision }) as unknown as SealedFog), after);
  world.fogs = [...world.fogs.filter(({ view }) => !after.some((one) => one.view === view)), ...after];
}
const seen = async (sheet: string) => {
  const row = server.copies.get(sheet);
  return row ? openCopy(sheet === MAP ? picture.key : viewKey(sheet), access.campaignId, sheet, row) : null;
};
const names = async (sheet: string) => (await seen(sheet))?.map(({ of }) => (of.kind === 'named' ? of.name : of.kind === 'character' && of.id === MIRA ? 'Mira' : of.kind)).sort() ?? null;
async function drag(sheet: string, x: number, from = 's-mira', character = MIRA): Promise<void> {
  const at = sheet === MAP ? { x, y: 200 } : onCopy({ x, y: 200 }, shift);
  const sealed = await sealMove(sheet === MAP ? picture.key : viewKey(sheet), access.campaignId, sheet, character, { from: mark(from), ...at });
  const row = server.copies.get(sheet);
  if (!row) throw new Error('no copy');
  row.moves = [...row.moves.filter((one) => one.character !== character), { id: id((server.count += 1)), character, key: 0, at: new Date(1_800_000_000_000 + server.count * 1000).toISOString(), ...sealed }];
}

beforeEach(() => {
  Object.assign(server, { board: null, copies: new Map(), fogs: new Map(), heads: new Map(), dropped: [], sent: [], alone: 0, before: [], npcs: [], pcs: [MIRA, TOM], memberships: [{ partyId: PARTY_A, characterId: MIRA, status: 'active' }, { partyId: PARTY_B, characterId: TOM, status: 'active' }] });
  Object.assign(world, { fogs: [], fogged: false, locked: [] });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('figures on a map without fog', () => {
  it('begins a board with the first figure and stores nothing when nothing changes', async () => {
    await save();
    expect([server.sent.length, server.heads.size]).toEqual([0, 0]);
    await save(place(mira(100), figure('fire', 300)));
    expect(await names(MAP)).toEqual(['Mira', 'fire']);
    // A second browser opens the map, and somebody puts a figure where it is
    await save();
    await save(place(figure('fire', 300)));
    expect([server.sent.length, server.heads.size]).toEqual([1, 1]);
  });

  it('leaves the players\' row alone when only DM roles see the change', async () => {
    await save(place(figure('fire', 300)));
    await save(place(figure('trap', 500, { kept: true })));
    await save(to('trap', 600));
    expect(server.sent.map(({ copies }) => copies[0].seen === null)).toEqual([false, true, true]);
    await save({ do: 'show', ids: [mark('trap')] });
    expect(await names(MAP)).toEqual(['fire', 'trap']);
    await save({ do: 'drop', ids: [mark('trap'), mark('fire')] });
    expect(server.copies.size).toBe(0);
  });

  it('puts the changes of two DMs together, and only one of two first boards stays', async () => {
    server.before.push(() => save(place(figure('fire', 300))));
    await save(place(figure('tent', 100)));
    expect(await names(MAP)).toEqual(['fire', 'tent']);
    expect([server.heads.size, server.dropped.length]).toEqual([1, 1]);
    server.before.push(() => save(to('fire', 400, 'other')));
    const board = await save(to('tent', 200));
    expect(board.figures.map(({ x }) => x).sort()).toEqual([200, 400]);
  });

  it('makes changes from the figures as they are, again for every try', async () => {
    await save(place(figure('goblin', 300), figure('ogre', 500)));
    server.before.push(() => save({ do: 'drop', ids: [mark('goblin')] }, { do: 'keep', ids: [mark('ogre')] }));
    const read: string[][] = [];
    await storeFigures(access, source, (figures) => {
      read.push(figures.map(({ id: own, kept }) => own + (kept ? ' kept' : '')));
      return [{ do: 'drop', ids: figures.map(({ id: own }) => own) }];
    });
    expect(read).toEqual([[mark('goblin'), mark('ogre')], [`${mark('ogre')} kept`]]);
    expect(await names(MAP)).toBeNull();
  });

  it('refuses more than a map holds and leaves nothing behind', async () => {
    const many = Array.from({ length: 201 }, (_, n) => figure(`m${n}`, 1));
    await expect(save(place(...many))).rejects.toBeInstanceOf(FiguresFullError);
    expect([server.heads.size, server.sent.length]).toEqual([0, 0]);
  });

  it('tells names of NPCs only while players know them, and stores nothing when it can\'t tell', async () => {
    server.npcs = [{ id: NPC, revealed: true, name: 'Old Tom' }];
    await save(place(figure('n', 100, { of: { kind: 'npc', id: NPC } }), mira(50)));
    expect(await names(MAP)).toEqual(['Mira', 'Old Tom']);
    server.npcs[0].name = null;
    await expect(save(to('n', 120))).rejects.toBeInstanceOf(FiguresUnreadableError);
    server.npcs[0] = { id: NPC, revealed: false, name: 'Old Tom' };
    await save();
    expect(await names(MAP)).toEqual(['Mira', 'unknown']);
    expect(JSON.stringify(await seen(MAP))).not.toMatch(/Old Tom|000000000009/);
    // Deleted, and a character who left
    server.npcs = [];
    server.pcs = [TOM];
    expect((await save()).figures).toEqual([]);
  });
});

describe('moves of players', () => {
  it('are taken over with the same spot, and a later one stays', async () => {
    await save(place(mira(100), figure('fire', 300)));
    await drag(MAP, 180);
    // While it is being taken over the player goes on
    server.before.push(() => drag(MAP, 220));
    const board = await save();
    expect(board.figures.find(({ of }) => of.kind === 'character')).toMatchObject({ x: 220, spot: mark('s-mira') });
    expect(server.copies.get(MAP)?.moves).toEqual([]);
    expect(await seen(MAP)).toMatchObject([{ x: 220 }, { x: 300 }]);
  });

  it('give way to a DM who moved the figure, and a forged one goes', async () => {
    await save(place(mira(100)));
    await drag(MAP, 180);
    expect((await save(to('mira', 400))).figures[0]).toMatchObject({ x: 400, spot: mark('later') });
    await drag(MAP, 150);
    await drag(MAP, 9000, 'later', TOM);
    expect((await save()).figures[0]).toMatchObject({ x: 400 });
    expect(server.copies.get(MAP)?.moves).toEqual([]);
  });
});

describe('figures and fog', () => {
  it('go together: covered in the same step, back with another tag', async () => {
    await save(place(mira(100), figure('fire', 300)));
    const whole = await seen(MAP);
    await stroke(fogOf(A, 1, 600));
    expect(server.copies.has(MAP)).toBe(false);
    expect(await names(A)).toEqual(['Mira', 'fire']);
    const tagOf = async (sheet: string) => (await seen(sheet))?.find(({ tag }) => tag)?.tag;
    const [first, before] = [await tagOf(A), whole?.find(({ tag }) => tag)?.tag];
    await stroke(fogOf(A, 2, 200));
    expect(await names(A)).toEqual(['Mira']);
    await stroke(fogOf(A, 3, 600));
    const second = await tagOf(A);
    // Lifted: the copy of the whole map begins anew
    server.copies.clear();
    server.fogs.clear();
    Object.assign(world, { fogs: [], fogged: false });
    await save();
    expect(new Set([before, first, second, await tagOf(MAP)]).size).toBe(4);
    expect(server.alone).toBe(0);
  });

  it('gives an unknown another tag after everything was covered', async () => {
    server.npcs = [{ id: NPC, revealed: false, name: null }];
    await save(place(figure('n', 100, { of: { kind: 'npc', id: NPC } })));
    await stroke(fogOf(A, 1, 600));
    const before = await seen(A);
    await stroke(fogOf(A, 2, 0));
    expect(server.copies.has(A)).toBe(false);
    await stroke(fogOf(A, 3, 600));
    expect(await seen(A)).toEqual([{ ...before?.[0], tag: expect.any(String) }]);
    expect((await seen(A))?.[0].tag).not.toBe(before?.[0].tag);
  });

  it('tells one group nothing of what another sees', async () => {
    await save(place(figure('fire', 100), figure('tent', 700)));
    await stroke(fogOf(A, 1, 1024), fogOf(B, 1, 400));
    expect([await names(A), await names(B)]).toEqual([['fire', 'tent'], ['fire']]);
    await save(to('tent', 800));
    await stroke(fogOf(A, 2, 300));
    expect(server.sent.slice(-2).map(({ copies }) => copies.find(({ sheet }) => sheet === B)?.seen)).toEqual([null, null]);
    // The own character shows in the fog; in the other group she is gone
    await save(place(mira(900)));
    expect([await names(A), await names(B)]).toEqual([['Mira', 'fire'], ['fire']]);
    expect((await seen(A))?.find(({ of }) => of.kind === 'character')).toMatchObject({ spot: mark('s-mira'), ...onCopy({ x: 900, y: 200 }, shift) });
  });

  it('takes open moves over before a copy ends, and nobody can hold the fog up by dragging', async () => {
    await save(place(mira(100)));
    await drag(MAP, 150);
    await stroke(fogOf(A, 1, 600));
    expect(server.sent.at(-1)?.taken).toHaveLength(1);
    expect(await seen(A)).toMatchObject([onCopy({ x: 150, y: 200 }, shift)]);
    server.memberships = [];
    // Not in the group any more, so covering ends the copy; the player drags without a pause
    server.before.push(() => drag(A, 160), () => drag(A, 170));
    await stroke(fogOf(A, 2, 0));
    expect(server.copies.has(A)).toBe(false);
    expect(server.sent.at(-1)?.dropMoves).toBe(true);
  });

  it('a character in two groups: the latest move counts, and both go', async () => {
    server.memberships.push({ partyId: PARTY_B, characterId: MIRA, status: 'active' });
    await save(place(mira(100)));
    await stroke(fogOf(A, 1, 600), fogOf(B, 1, 600));
    await drag(A, 150);
    await drag(B, 200);
    await save();
    expect([await seen(A), await seen(B)]).toMatchObject([[onCopy({ x: 200, y: 200 }, shift)], [onCopy({ x: 200, y: 200 }, shift)]]);
    expect(server.sent.at(-1)?.taken).toHaveLength(2);
  });

  it('stores the fog alone when it can\'t tell the figures, and brings them back later', async () => {
    server.npcs = [{ id: NPC, revealed: true, name: 'Old Tom' }];
    await save(place(figure('n', 100, { of: { kind: 'npc', id: NPC } })));
    await stroke(fogOf(A, 1, 600));
    server.npcs[0].name = null;
    await stroke(fogOf(A, 2, 700));
    expect(server.alone).toBe(1);
    server.npcs[0].name = 'Old Tom';
    await save();
    // Shut for players until now, so it is stored although it says the same
    expect(server.sent.at(-1)?.copies[0].seen).toHaveProperty('iv');
    expect(server.fogs.get(A)).toEqual({ revision: 2, made: 2 });
    await save();
    expect(server.sent).toHaveLength(3);
  });

  it('covers a place whatever goes wrong with the figures', async () => {
    await save(place(figure('fire', 100)));
    await stroke(fogOf(A, 1, 600));
    // Groups that don't load
    const groups = source.groups;
    source.groups = async () => {
      throw new TypeError('Failed to fetch');
    };
    await stroke(fogOf(A, 2, 0)).finally(() => (source.groups = groups));
    expect([server.alone, server.fogs.get(A)]).toEqual([1, { revision: 2, made: 1 }]);
    // Others who are always faster
    server.before.push(...Array.from({ length: 3 }, () => async () => {
      throw await conflict();
    }));
    await stroke(fogOf(A, 3, 100));
    expect([server.alone, server.fogs.get(A)?.revision, server.before.length]).toEqual([2, 3, 0]);
  });

  it('gives nobody a copy while fog lies on the map without any group', async () => {
    await save(place(figure('fire', 100)));
    world.fogged = true;
    await save();
    expect(server.copies.size).toBe(0);
    world.locked = [PARTY_A];
    await expect(save(to('fire', 200))).rejects.toBeInstanceOf(FiguresUnreadableError);
  });

  it('gives up after some tries when others are always faster', async () => {
    await save(place(figure('fire', 100)));
    // A group this browser never hears of
    server.before.push(...Array.from({ length: 9 }, () => async () => void server.fogs.set(B, { revision: 1, made: null })));
    await expect(save(to('fire', 200))).rejects.toMatchObject({ status: 409 });
    expect(server.before).toHaveLength(4);
    // Waits up to two seconds between its tries
  }, 30_000);
});
