/** Boards, copies and moves as they are stored: size, place, strictness */
import { describe, expect, it } from 'vitest';
import { BOARD_BYTES, boardJson, isFull, NAME_MAX, parseBoard } from '../board';
import { copyJson, moveJson, parseCopy, parseMove } from '../copy';
import { FIGURES_MAX, type Figure, type SeenFigure } from '../figure';
import { newBoardHead, parseBoardHead } from '../head';
import { FIGURE_SIZES, newMark, openBoard, openCopy, openMove, sealBoard, sealCopy, sealMove, tagsOf } from '../seal';
import { LOST_MAX, seenFigures } from '../seen';

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const mark = (value: number) => `mark_${String(value).padStart(11, '0')}`;
const key = Buffer.alloc(32, 7).toString('base64');
const [CAMPAIGN, MAP] = [id(1), id(2)];
const figure = (value: number, more: Partial<Figure> = {}): Figure => ({ id: mark(value), of: { kind: 'marker', name: `M${value}` }, size: 'medium', spot: mark(1000 + value), x: 10, y: 20, ...more });
const decoded = (text: string) => Buffer.from(text, 'base64').length;

describe('the stored board', () => {
  const [A, B, GONE] = [id(11), id(12), id(13)];
  const board = { figures: [figure(1, { lost: { [B]: 3, [GONE]: 9 } }), figure(2, { kept: true, lost: { [GONE]: 1 } }), figure(3)], begun: { [B]: 4, [A]: 1, [GONE]: 2 } };

  it('lists the views once and counts with numbers; views that are gone fall out', () => {
    const json = boardJson(board, [MAP, B, A]);
    expect(json).toMatchObject({ sheets: [[A, 1], [B, 4]], figures: [{ lost: [0, 3] }, { kept: true }, {}] });
    expect(JSON.stringify(json)).not.toContain(GONE);
    expect(parseBoard(JSON.parse(JSON.stringify(json)))).toEqual({ figures: [figure(1, { lost: { [B]: 3 } }), figure(2, { kept: true }), figure(3)], begun: { [A]: 1, [B]: 4 } });
  });

  it('remembers which NPC a fighter was, and tells no player', () => {
    const graf = figure(4, { of: { kind: 'fighter', encounter: id(1), pid: 'graf' }, npc: id(5) });
    expect(parseBoard(JSON.parse(JSON.stringify(boardJson({ figures: [graf], begun: {} }, []))))?.figures).toEqual([graf]);
    const seen = seenFigures([graf], null, new Set(), new Map(), () => mark(9));
    expect(seen).toHaveLength(1);
    expect(JSON.stringify(copyJson(seen ?? []))).not.toContain(id(5));
  });

  it('always fits, however often twelve groups lost sight of 200 figures', async () => {
    const views = Array.from({ length: 13 }, (_, n) => id(100 + n));
    const [begun, lost] = [Object.fromEntries(views.map((view) => [view, 999_999_999])), Object.fromEntries(views.map((view) => [view, LOST_MAX]))];
    const many = Array.from({ length: FIGURES_MAX }, (_, n) => figure(n, { of: { kind: 'marker', name: 'n' }, size: 'gargantuan', kept: true, x: 8191.125, y: 8191.125 }));
    let name = 1;
    const longer = (length: number) => many.map((one) => ({ ...one, of: { kind: 'marker' as const, name: 'n'.repeat(length) } }));
    while (name < NAME_MAX && !isFull([], { do: 'place', figures: longer(name + 1) })) name += 1;
    const full = longer(name);
    expect(JSON.stringify(boardJson({ figures: full, begun: {} }, [])).length).toBeGreaterThan(BOARD_BYTES * 0.8);
    const sealed = await sealBoard(key, { campaignId: CAMPAIGN, mapId: MAP, revision: 1 }, { figures: full.map((one) => ({ ...one, lost })), begun }, views);
    expect(decoded(sealed.ciphertext)).toBe(FIGURE_SIZES[2]);
  });

  it('takes no more than a map holds, but never refuses anything else', () => {
    const full = Array.from({ length: FIGURES_MAX }, (_, n) => figure(n));
    expect(isFull(full.slice(1), { do: 'place', figures: [figure(900)] })).toBe(false);
    expect(isFull(full, { do: 'place', figures: [figure(900)] })).toBe(true);
    expect(isFull(full, { do: 'place', figures: [full[0]] })).toBe(false);
    expect(isFull([], { do: 'place', figures: full.map((one) => ({ ...one, of: { kind: 'marker', name: '\u4e00'.repeat(NAME_MAX) } })) })).toBe(true);
    for (const change of [{ do: 'keep', ids: [mark(1)] }, { do: 'drop', ids: [mark(1)] }, { do: 'move', spot: mark(5), to: [{ id: mark(1), x: 1, y: 1 }] }] as const) expect(isFull(full, change)).toBe(false);
  });

  it('is read strictly', () => {
    const good = JSON.parse(JSON.stringify(boardJson(board, [A, B]))) as { sheets: unknown[]; figures: Record<string, unknown>[] };
    const [one] = good.figures;
    const mira = { ...one, of: { kind: 'character', id: id(5) } };
    for (const bad of [
      null, [], { ...good, v: 2 }, { ...good, more: 1 }, { ...good, sheets: [[A, 1], [A, 1]] }, { ...good, sheets: [[A, 0]] }, { ...good, sheets: [[A, 1, 1]] }, { ...good, sheets: [['x', 1]] },
      ...[{ ...one, id: 'short' }, { ...one, spot: `${mark(1)}!` }, { ...one, size: 'big' }, { ...one, x: -1 }, { ...one, y: 8193 }, { ...one, x: '1' }, { ...one, kept: false }, { ...one, npc: id(5) }, { ...one, of: { kind: 'fighter', encounter: id(1), pid: 'a' }, npc: 'x' }, { ...one, lost: [1, 1, 1] }, { ...one, lost: [-1] }, { ...one, lost: [LOST_MAX + 1] }, { ...one, more: 1 },
        { ...one, of: { kind: 'marker', name: '' } }, { ...one, of: { kind: 'marker', name: 'n', id: id(1) } }, { ...one, of: { kind: 'npc', id: 'x' } }, { ...one, of: { kind: 'fighter', encounter: id(1) } }, { ...one, of: { kind: 'unknown' } }].map((figure) => ({ ...good, figures: [figure] })),
      { ...good, figures: [one, one] }, { ...good, figures: [mira, { ...mira, id: mark(77) }] }, { ...good, figures: Array.from({ length: FIGURES_MAX + 1 }, (_, n) => figure(n)) },
    ]) expect(parseBoard(bad)).toBeNull();
  });
});

describe('a stored copy', () => {
  const mira: SeenFigure = { of: { kind: 'character', id: id(5) }, size: 'medium', x: 1, y: 2, spot: mark(1) };
  const fire: SeenFigure = { tag: mark(2), of: { kind: 'named', name: 'Fire' }, size: 'tiny', x: 1, y: 2 };

  it('is read strictly, and names no more than players may know', () => {
    expect(parseCopy(copyJson([mira, fire]))).toEqual([mira, fire]);
    for (const bad of [{ v: 1 }, { v: 1, figures: [mira], total: 2 }, ...[{ ...mira, tag: mark(1) }, { ...fire, tag: undefined }, { ...fire, spot: mark(1) }, { ...mira, id: mark(1) }, { ...mira, kept: true }, { ...mira, x: 50_000 }, { ...fire, of: { kind: 'npc', id: id(1) } }, { ...fire, of: { kind: 'unknown', name: 'Tom' } }].map((one) => ({ v: 1, figures: [one] })), { v: 1, figures: [fire, fire] }, { v: 1, figures: [mira, mira] }]) expect(parseCopy(bad)).toBeNull();
    expect(parseMove(moveJson({ from: mark(1), x: 1, y: 2 }))).toEqual({ from: mark(1), x: 1, y: 2 });
    for (const bad of [{ v: 1, from: 'x', x: 1, y: 2 }, { v: 1, from: mark(1), x: 1 }, { v: 1, from: mark(1), x: 1, y: 2, character: id(5) }, { v: 1, from: mark(1), x: null, y: 2 }]) expect(parseMove(bad)).toBeNull();
  });

  it('fits with 200 of the longest names, and starts at the same size as an almost empty one', async () => {
    const npcs = new Map(Array.from({ length: FIGURES_MAX }, (_, n) => [id(n), ['\u4e00', '"', '\u0001', '\ud83d\ude00', '\ud83d'][n % 5].repeat(200)]));
    const all = [...npcs.keys()].map((npc, n) => figure(n, { of: { kind: 'npc', id: npc }, size: 'gargantuan', x: 8191.125, y: 8191.125 }));
    const seen = seenFigures(all, { mask: { size: { width: 8192, height: 8192 }, columns: 1, rows: 1, open: new Uint8Array([1]) }, shift: { x: 63, y: 63 } }, new Set(), npcs, await tagsOf(key, all, MAP, {}));
    expect(decoded((await sealCopy(key, CAMPAIGN, MAP, seen ?? [])).ciphertext)).toBe(FIGURE_SIZES[2]);
    for (const some of [[fire], Array.from({ length: 12 }, (_, n) => ({ ...fire, tag: mark(n) }))]) expect(decoded((await sealCopy(key, CAMPAIGN, MAP, some)).ciphertext)).toBe(FIGURE_SIZES[0]);
  });
});

describe('sealing', () => {
  it('binds everything to its place', async () => {
    const at = { campaignId: CAMPAIGN, mapId: MAP, revision: 3 };
    const board = await sealBoard(key, at, { figures: [figure(1)], begun: {} }, []);
    expect(await openBoard(key, at, board)).toEqual({ figures: [figure(1)], begun: {} });
    for (const other of [{ ...at, revision: 2 }, { ...at, mapId: id(9) }, { ...at, campaignId: id(9) }]) expect(await openBoard(key, other, board)).toBeNull();
    const copy = await sealCopy(key, CAMPAIGN, MAP, []);
    expect(await openCopy(key, CAMPAIGN, MAP, copy)).toEqual([]);
    expect(await openCopy(key, CAMPAIGN, id(9), copy)).toBeNull();
    const move = await sealMove(key, CAMPAIGN, MAP, id(5), { from: mark(1), x: 1, y: 2 });
    expect(decoded(move.ciphertext)).toBe(272);
    expect(await openMove(key, CAMPAIGN, MAP, id(5), move)).toEqual({ from: mark(1), x: 1, y: 2 });
    for (const [sheet, character] of [[MAP, id(6)], [id(9), id(5)]]) expect(await openMove(key, CAMPAIGN, sheet, character, move)).toBeNull();
    expect(await openMove(Buffer.alloc(32, 8).toString('base64'), CAMPAIGN, MAP, id(5), move)).toBeNull();
  });

  it('gives tags that are the same for the same state only', async () => {
    const one = figure(1);
    const tag = async (sheet: string, begun = {}, of = one, by = key) => (await tagsOf(by, [of], sheet, begun))(of);
    const all = [await tag(MAP), await tag(id(9)), await tag(MAP, { [MAP]: 1 }), await tag(MAP, {}, { ...one, lost: { [MAP]: 1 } }), await tag(MAP, {}, one, Buffer.alloc(32, 8).toString('base64')), await tag(MAP, {}, { ...one, id: mark(2) })];
    expect(new Set(all).size).toBe(all.length);
    expect(await tag(MAP, { [id(9)]: 5 }, { ...one, x: 99, spot: mark(4), lost: { [id(9)]: 3 } })).toBe(all[0]);
    expect(all.every((value) => /^[A-Za-z0-9_-]{16}$/.test(value))).toBe(true);
    expect(newMark((bytes) => bytes.fill(255))).toBe('_'.repeat(16));
  });

  it('knows its head', () => {
    expect(parseBoardHead(newBoardHead(MAP))).toMatchObject({ v: 1, map: MAP });
    for (const bad of [{ v: 1, map: MAP }, { v: 1, map: 'x', key }, { v: 1, map: MAP, key, title: 'x' }, { v: 1, map: MAP, key: 'x' }]) expect(parseBoardHead(bad)).toBeNull();
  });
});
