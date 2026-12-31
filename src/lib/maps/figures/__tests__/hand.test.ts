/** Changes of a DM on their way to the server, and what a page shows of the figures */
import { describe, expect, it, vi } from 'vitest';
import { changed, type FigureChange } from '../changes';
import type { Figure } from '../figure';
import { openHand } from '../hand';
import { apart, inView } from '../look';
import { boardTokens, calledIn, copyTokens } from '../token';

const figure = (id: string, x: number, more: Partial<Figure> = {}): Figure => ({ id, of: { kind: 'marker', name: id }, size: 'medium', spot: `s-${id}`, x, y: 0, ...more });
const move = (id: string, x: number): FigureChange => ({ do: 'move', spot: `to-${x}`, to: [{ id, x, y: 0 }] });
const xs = (figures: readonly Figure[]) => Object.fromEntries(figures.map(({ id, x }) => [id, x]));

function server(first: Figure[]) {
  const state = { figures: first as readonly Figure[], sent: [] as number[], loads: 0, fail: [] as unknown[], waits: null as Promise<void> | null };
  const refused = vi.fn();
  const hand = openHand(
    { figures: first as readonly Figure[] },
    {
      load: async () => ((state.loads += 1), { figures: state.figures }),
      save: async (changes) => {
        state.sent.push(changes.length);
        await state.waits;
        const problem = state.fail.shift();
        if (problem) throw problem;
        state.figures = changes.reduce(changed, state.figures);
        return { figures: state.figures, begun: {} };
      },
      isRefused: (err) => err === 'full',
      onRefused: refused,
      onChange: () => undefined,
    },
  );
  return { state, hand, refused };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('figures in the hand', () => {
  it('shows a change at once and puts together what comes while it saves', async () => {
    const { state, hand } = server([figure('a', 0), figure('b', 0)]);
    let go = () => {};
    state.waits = new Promise((resolve) => (go = resolve));
    hand.change([move('a', 1)]);
    hand.change([move('b', 2)]);
    hand.change([move('a', 3)]);
    expect([xs(hand.figures()), hand.state()]).toEqual([{ a: 3, b: 2 }, 'saving']);
    go();
    await settle();
    expect([state.sent, xs(state.figures), hand.state()]).toEqual([[1, 2], { a: 3, b: 2 }, 'idle']);
  });

  it('keeps what could not be stored in sight, and stores or drops it', async () => {
    const { state, hand } = server([figure('a', 0)]);
    state.fail = ['offline', 'offline'];
    hand.change([move('a', 1)]);
    await settle();
    expect([hand.state(), hand.problem(), xs(hand.figures())]).toEqual(['failed', 'offline', { a: 1 }]);
    hand.retry();
    await settle();
    hand.discard();
    expect([hand.state(), xs(hand.figures())]).toEqual(['idle', { a: 0 }]);
    hand.change([move('a', 5)]);
    await settle();
    expect(xs(state.figures)).toEqual({ a: 5 });
  });

  it('drops only the change that is refused', async () => {
    const { state, hand, refused } = server([figure('a', 0)]);
    let go = () => {};
    state.waits = new Promise((resolve) => (go = resolve));
    hand.change([move('a', 1)]);
    hand.change([{ do: 'place', figures: [figure('c', 9)] }]);
    hand.change([move('a', 2)]);
    // The two together, then the first of them alone
    state.fail = [undefined, 'full', 'full'];
    go();
    await settle();
    expect([refused.mock.calls.length, xs(state.figures), hand.state()]).toEqual([1, { a: 2 }, 'idle']);
  });

  it('loads again after a save when somebody else changed something meanwhile', async () => {
    const { state, hand } = server([figure('a', 0)]);
    hand.change([move('a', 1)]);
    await hand.reload();
    expect(state.loads).toBe(0);
    await settle();
    expect(state.loads).toBe(1);
  });
});

describe('figures on the page', () => {
  it('sets several on one spot beside each other and leaves the others', () => {
    const [a, b, c] = [figure('a', 10), figure('b', 10), figure('c', 150)];
    const drawn = apart([a, b, c], () => 100);
    expect(drawn.get(c)).toEqual({ x: 150, y: 0, width: 100 });
    const [one, other] = [drawn.get(a), drawn.get(b)];
    expect(Math.hypot((one?.x ?? 0) - (other?.x ?? 0), (one?.y ?? 0) - (other?.y ?? 0))).toBeGreaterThan(one?.width ?? 0);
    // Within a little more than their cell
    expect([one, other].every((figure) => figure && Math.abs(figure.y) + figure.width / 2 <= 63)).toBe(true);
  });

  it('keeps every one of a crowd in sight', () => {
    const crowd = Array.from({ length: 6 }, (_, index) => figure(`w${index}`, 10 + index * 4));
    const drawn = [...apart(crowd, () => 100).values()];
    for (const [index, one] of drawn.entries()) for (const other of drawn.slice(index + 1)) expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(one.width);
  });

  it('moves neighbours apart that would cover each other, and leaves those in cells of their own', () => {
    const near = [figure('a', 0), figure('b', 70), figure('c', 130)];
    const drawn = [...apart(near, () => 100).values()];
    for (const [index, one] of drawn.entries()) for (const other of drawn.slice(index + 1)) expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(95);
    drawn.forEach((one, index) => expect(Math.abs(one.x - near[index].x)).toBeLessThanOrEqual(50));
    const cells = [figure('a', 0), figure('b', 100), figure('c', 200)];
    expect([...apart(cells, () => 100).values()].map(({ x }) => x)).toEqual([0, 100, 200]);
  });

  it('asks a view whether a place lies in sight', () => {
    const mask = { left: 2, top: 1, columns: 2, rows: 1, open: Uint8Array.from([1, 0]) };
    const at = (column: number, row: number) => inView(mask, { x: column * 8 + 1, y: row * 8 + 1 });
    expect([at(2, 1), at(3, 1), at(1, 1), at(4, 1), at(2, 0)]).toEqual([true, false, false, false, false]);
  });

  const cards = { characters: new Map([['m', { id: 'm', name: 'Mira', own: true }]]), npcs: new Map([['n', { id: 'n', name: 'Holm', own: false }], ['o', { id: 'o', name: 'Wache', own: false }], ['p', { id: 'p', name: 'Wache', own: false }]]) };
  it('names figures of a board from their cards', () => {
    const tokens = boardTokens([figure('1', 0, { of: { kind: 'character', id: 'm' } }), figure('2', 0, { of: { kind: 'npc', id: 'x' }, kept: true }), figure('3', 0)], ({ kept }) => !kept, cards);
    expect(tokens.map(({ kind, name, own, kept, unseen, movable }) => [kind, name, own, kept, unseen, movable])).toEqual([['character', 'Mira', true, false, false, true], ['npc', '', false, true, true, true], ['marker', '3', false, false, false, true]]);
  });

  it('calls only an NPC players don\'t know yet unknown, not one whose name is missing', () => {
    const texts = { unknown: 'Unknown', who: { character: 'Character', npc: 'NPC', marker: 'Marker', fighter: 'Combatant', unknown: 'Unknown figure' } };
    const whose = { ...cards, npcs: null };
    const names = (from: Parameters<typeof boardTokens>[2]) => boardTokens([figure('1', 0, { of: { kind: 'character', id: 'm' } }), figure('2', 0, { of: { kind: 'npc', id: 'n' } })], () => true, from).map((token) => calledIn(texts, token));
    expect(names({ characters: null, npcs: null })).toEqual(['Character', 'NPC']);
    expect(names(whose)).toEqual(['Mira', 'NPC']);
    expect(copyTokens([{ of: { kind: 'unknown' }, size: 'medium', x: 0, y: 0 }], { x: 0, y: 0 }, () => false, cards).map((token) => calledIn(texts, token))).toEqual(['Unknown']);
  });

  it('shows players a picture only where a name says for certain whose it is, and lets them move their own', () => {
    const seen = (of: Parameters<typeof copyTokens>[0][number]['of'], tag?: string) => ({ of, size: 'medium' as const, x: 1000, y: 600, ...(tag ? { tag } : {}) });
    const tokens = copyTokens([seen({ kind: 'character', id: 'm' }), seen({ kind: 'named', name: 'Holm' }, 'a'), seen({ kind: 'named', name: 'Wache' }, 'b'), seen({ kind: 'unknown' }, 'c')], { x: 900, y: 500 }, (id) => id === 'm', cards);
    expect(tokens.map(({ kind, name, card, movable, x, y }) => [kind, name, card?.id ?? null, movable, x, y])).toEqual([['character', 'Mira', 'm', true, 100, 100], ['npc', 'Holm', 'n', false, 100, 100], ['marker', 'Wache', null, false, 100, 100], ['unknown', '', null, false, 100, 100]]);
  });
});
