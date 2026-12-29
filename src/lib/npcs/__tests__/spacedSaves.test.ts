import { expect, it, vi } from 'vitest';
import { spacedSaves } from '../spacedSaves';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
function setup() {
  const pauses: (() => void)[] = [];
  const [done, failed] = [vi.fn(), vi.fn()];
  const saves = spacedSaves<string, number>(done, failed, () => new Promise((resolve) => void pauses.push(resolve)));
  const stored: [string, number][] = [];
  const save = vi.fn(async (value: string, handle: number) => (stored.push([value, handle]), handle + 1));
  /** The server's second is over */
  const rest = async () => {
    pauses.shift()?.();
    await settled();
  };
  return { saves, done, failed, stored, save, rest };
}

it('stores the first change at once and of what follows only the newest, on the state stored before', async () => {
  const { saves, done, stored, save, rest } = setup();
  for (const value of ['a', 'b', 'c']) saves.put(value, 1, save);
  await settled();
  // The three came together, so the newest was all there was to store
  expect(stored).toEqual([['c', 1]]);
  expect(done).toHaveBeenCalledOnce();
  saves.put('d', 2, save);
  await settled();
  saves.put('e', 2, save);
  expect(stored).toHaveLength(1);
  await rest();
  expect(stored).toEqual([['c', 1], ['e', 2]]);
  expect(saves.open()).toBe(false);
});

it('tries again when the server wants a pause, with what is newest then', async () => {
  const { saves, done, failed, stored, save, rest } = setup();
  save.mockRejectedValueOnce(Object.assign(new Error(), { status: 429 }));
  saves.put('a', 1, save);
  await settled();
  expect(done).not.toHaveBeenCalled();
  saves.put('b', 1, save);
  await rest();
  expect(stored).toEqual([['b', 1]]);
  expect(failed).not.toHaveBeenCalled();
  expect(done).toHaveBeenCalledOnce();
});

it('gives up once with everything that waits, and takes the next change on the state the page shows then', async () => {
  const { saves, done, failed, stored, save, rest } = setup();
  let refuse: (err: unknown) => void = () => undefined;
  save.mockReturnValueOnce(new Promise((_, reject) => void (refuse = reject)));
  saves.put('a', 1, save);
  await settled();
  saves.put('b', 1, save);
  refuse(Object.assign(new Error(), { status: 409 }));
  await settled();
  expect([failed.mock.calls.length, done.mock.calls.length, save.mock.calls.length]).toEqual([1, 1, 1]);
  saves.put('c', 5, save);
  await rest();
  expect(stored).toEqual([['c', 5]]);
});

it('says so when the server goes on refusing', async () => {
  const { saves, failed, save, rest } = setup();
  save.mockRejectedValue(Object.assign(new Error(), { status: 429 }));
  saves.put('a', 1, save);
  await settled();
  for (let i = 0; i < 5; i++) await rest();
  expect(save).toHaveBeenCalledTimes(4);
  expect(failed).toHaveBeenCalledOnce();
});
