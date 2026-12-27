import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openKeeper, type KeeperParts, type KeptFog } from '../keeper';
import { coveredMask, withShape, type FogMask } from '../mask';

const size = { width: 80, height: 8 };
const covered = () => coveredMask(size);
const cell = (index: number, on = true) => (mask: FogMask) => withShape(mask, { kind: 'box', from: { x: index * 8, y: 0 }, to: { x: index * 8 + 8, y: 8 } }, on);
const seen = (mask: FogMask | undefined) => mask && [...mask.open].join('');
const conflict = new Error('conflict');

let stored: Map<string, KeptFog>;
let steps: string[][];
let failures: unknown[];
/** Steps each group still needs after the first */
let slow: number;
const parts: KeeperParts<KeptFog> = {
  load: async () => [...stored.values()],
  step: async (changes) => {
    await Promise.resolve();
    const failure = failures.shift();
    if (failure) throw failure;
    steps.push(changes.map(({ group, wanted }) => `${group} ${seen(wanted)}`));
    slow -= 1;
    const next = changes.map(({ group, wanted }) => ({ group, wanted, behind: slow > 0 }));
    for (const fog of next) stored.set(fog.group, fog);
    return next;
  },
  covered,
  isConflict: (err) => err === conflict,
  onChange: () => undefined,
};
const settled = (keeper: { state: () => string }) => vi.waitFor(() => expect(keeper.state()).not.toBe('saving'));

describe('strokes on their way to the server', () => {
  beforeEach(() => {
    [stored, steps, failures, slow] = [new Map(), [], [], 0];
  });

  it('shows a stroke at once and stores those drawn meanwhile together', async () => {
    const keeper = openKeeper([], parts);
    keeper.stroke(['a'], cell(0));
    expect(seen(keeper.wanted('a'))).toBe('1000000000');
    keeper.stroke(['a', 'b'], cell(1));
    keeper.stroke(['a'], cell(2));
    await settled(keeper);
    expect(steps).toEqual([['a 1000000000'], ['a 1110000000', 'b 0100000000']]);
    expect(keeper.state()).toBe('idle');
  });

  it('goes on until players have all of it', async () => {
    slow = 3;
    const keeper = openKeeper([], parts);
    keeper.stroke(['a'], cell(0));
    await settled(keeper);
    expect(steps).toHaveLength(3);
    expect(keeper.fogs()[0].behind).toBe(false);
  });

  it('does the stroke again on what another DM stored', async () => {
    const keeper = openKeeper([], parts);
    stored.set('a', { group: 'a', wanted: cell(9)(covered()), behind: false });
    failures = [conflict];
    keeper.stroke(['a'], cell(0));
    await settled(keeper);
    expect(seen(stored.get('a')?.wanted)).toBe('1000000001');
  });

  it('gives up after five tries and keeps the stroke until somebody decides', async () => {
    failures = Array.from({ length: 5 }, () => conflict);
    const keeper = openKeeper([], parts);
    keeper.stroke(['a'], cell(0));
    await settled(keeper);
    expect([keeper.state(), keeper.problem()]).toEqual(['failed', conflict]);
    // Drawn while saving is stopped: it waits as well
    keeper.stroke(['a'], cell(1));
    expect([keeper.state(), steps.length]).toEqual(['failed', 0]);
    keeper.retry();
    await settled(keeper);
    expect([keeper.state(), steps]).toEqual(['idle', [['a 1100000000']]]);
  });

  it('covers although an uncovering could not be stored, and says when only pictures are missing', async () => {
    stored.set('a', { group: 'a', wanted: cell(5)(covered()), behind: false });
    const keeper = openKeeper([...stored.values()], parts);
    failures = [new Error('full')];
    keeper.stroke(['a'], cell(0));
    await settled(keeper);
    expect([keeper.state(), keeper.pending()]).toEqual(['failed', true]);
    slow = 9;
    failures = [undefined, new Error('full')];
    keeper.stroke(['a'], cell(5, false));
    await settled(keeper);
    expect([steps, keeper.state(), keeper.pending()]).toEqual([['a 1000000000'].map((step) => [step]), 'failed', false]);
    // Nothing waits for a decision, so the next stroke is stored too
    keeper.stroke(['a'], cell(1));
    await settled(keeper);
    expect(steps[1]).toEqual(['a 1100000000']);
  });

  it('stops at once at any other failure, and lets go of what was not stored', async () => {
    const keeper = openKeeper([], parts);
    keeper.stroke(['a'], cell(0));
    await settled(keeper);
    failures = [new Error('full')];
    keeper.stroke(['a'], cell(1));
    await settled(keeper);
    expect(keeper.state()).toBe('failed');
    keeper.undo();
    keeper.discard();
    expect([keeper.state(), seen(keeper.wanted('a')), keeper.canUndo()]).toEqual(['idle', '1000000000', true]);
    keeper.undo();
    await settled(keeper);
    expect(seen(stored.get('a')?.wanted)).toBe('0000000000');
  });

  it('takes back only its own cells, for each group what it had', async () => {
    stored.set('b', { group: 'b', wanted: cell(1)(covered()), behind: false });
    const keeper = openKeeper([...stored.values()], parts);
    keeper.stroke(['a', 'b'], (mask) => cell(1)(cell(0)(mask)));
    await settled(keeper);
    // Another DM uncovers something else
    stored.set('a', { group: 'a', wanted: cell(7)(stored.get('a')?.wanted ?? covered()), behind: false });
    await keeper.reload();
    keeper.undo();
    await settled(keeper);
    expect([seen(stored.get('a')?.wanted), seen(stored.get('b')?.wanted)]).toEqual(['0000000100', '0100000000']);
    expect(keeper.canUndo()).toBe(false);
  });

  it('does nothing for a stroke that changes nothing', () => {
    const keeper = openKeeper([], parts);
    keeper.stroke(['a'], cell(0, false));
    expect([keeper.state(), keeper.canUndo()]).toEqual(['idle', false]);
  });

  it('carries on what another browser began only when asked', async () => {
    stored.set('a', { group: 'a', wanted: cell(0)(covered()), behind: true });
    const keeper = openKeeper([...stored.values()], parts);
    expect(steps).toEqual([]);
    keeper.goOn();
    await settled(keeper);
    expect(steps).toEqual([['a 1000000000']]);
  });

  it('is quiet once closed', async () => {
    const onChange = vi.fn();
    const keeper = openKeeper([], { ...parts, onChange });
    keeper.stroke(['a'], cell(0));
    keeper.close();
    onChange.mockClear();
    await vi.waitFor(() => expect(steps).toHaveLength(1));
    expect(onChange).not.toHaveBeenCalled();
  });
});
