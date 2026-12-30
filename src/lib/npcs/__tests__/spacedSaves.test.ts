import { expect, it, vi } from 'vitest';
import { spacedSaves } from '../spacedSaves';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const refused = (status: number) => Object.assign(new Error(), { status });
function setup() {
  const pauses: { ms: number; over: () => void }[] = [];
  const [done, failed] = [vi.fn(), vi.fn()];
  const saves = spacedSaves<string, number>((a, b) => a === b, done, failed, (ms) => new Promise((over) => void pauses.push({ ms, over })));
  const stored: [value: string, handle: number, leaving?: true][] = [];
  const save = vi.fn(async (value: string, handle: number, leaving: boolean) => (stored.push(leaving ? [value, handle, true] : [value, handle]), handle + 1));
  const read = vi.fn(async (): Promise<{ value: string; handle: number } | null> => null);
  /** The wait before the next save is over; how long it was */
  const rest = async () => {
    const pause = pauses.shift();
    pause?.over();
    await settled();
    return pause?.ms;
  };
  const put = async (value: string, handle: number) => {
    saves.put(value, handle, { save, read });
    await settled();
  };
  return { saves, put, done, failed, stored, save, read, rest };
}

it('stores the first change at once and of what follows only the newest, on the state stored before', async () => {
  const { put, done, stored, rest } = setup();
  await put('a', 1);
  expect(stored).toEqual([['a', 1]]);
  expect(done).toHaveBeenCalledOnce();
  for (const value of ['b', 'c', 'd']) await put(value, 2);
  expect(stored).toHaveLength(1);
  await rest();
  expect(stored).toEqual([['a', 1], ['d', 2]]);
  expect(done).toHaveBeenCalledTimes(2);
});

it.each([refused(429), refused(503), new TypeError('Failed to fetch')])('tries again after %o, with what is newest then', async (err) => {
  const { put, done, failed, stored, save, rest } = setup();
  save.mockRejectedValueOnce(err);
  await put('a', 1);
  expect(done).not.toHaveBeenCalled();
  await put('b', 1);
  await rest();
  expect(stored).toEqual([['b', 1]]);
  expect(failed).not.toHaveBeenCalled();
  expect(done).toHaveBeenCalledOnce();
});

it('goes on from a save whose answer got lost', async () => {
  const { put, failed, stored, save, read, rest } = setup();
  save.mockRejectedValueOnce(new TypeError()).mockRejectedValueOnce(refused(409));
  read.mockResolvedValue({ value: 'a', handle: 2 });
  await put('a', 1);
  await put('b', 1);
  await rest();
  await rest();
  expect(stored).toEqual([['b', 2]]);
  expect(failed).not.toHaveBeenCalled();
});

it('gives up when somebody else stored something, also after a lost answer', async () => {
  const { put, failed, save, read, rest } = setup();
  save.mockRejectedValueOnce(new TypeError()).mockRejectedValueOnce(refused(409));
  read.mockResolvedValue({ value: 'theirs', handle: 2 });
  await put('a', 1);
  await rest();
  expect(failed).toHaveBeenCalledOnce();
  expect(save).toHaveBeenCalledTimes(2);
});

it('gives up once with everything that waits, and takes the next change on the state the page shows then', async () => {
  const { put, done, failed, stored, save, read, rest } = setup();
  let refuse: (err: unknown) => void = () => undefined;
  save.mockReturnValueOnce(new Promise((_, reject) => void (refuse = reject)));
  await put('a', 1);
  await put('b', 1);
  refuse(refused(409));
  await settled();
  expect([failed.mock.calls.length, done.mock.calls.length, save.mock.calls.length]).toEqual([1, 1, 1]);
  // Nothing was unclear, so nobody has to look
  expect(read).not.toHaveBeenCalled();
  await put('c', 5);
  await rest();
  expect(stored).toEqual([['c', 5]]);
});

it('says so when the server can not be reached for long', async () => {
  const { put, failed, save, rest } = setup();
  save.mockRejectedValue(new TypeError());
  await put('a', 1);
  const waits: (number | undefined)[] = [];
  for (let i = 0; i < 5; i++) waits.push(await rest());
  expect(waits).toEqual([1100, 2000, 5000, 15_000, 30_000]);
  expect(save).toHaveBeenCalledTimes(6);
  expect(failed).toHaveBeenCalledOnce();
});

it('sends what waits as soon as the page is put away', async () => {
  const { saves, put, stored } = setup();
  await put('a', 1);
  await put('b', 2);
  expect(stored).toHaveLength(1);
  saves.leave(true);
  await settled();
  expect(stored).toEqual([['a', 1], ['b', 2, true]]);
});
