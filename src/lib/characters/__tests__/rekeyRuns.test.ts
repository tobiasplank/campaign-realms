/** Several characters that wait on one page: the reload comes after the last of them (rekeyRuns.ts). */
import { expect, it } from 'vitest';
import { RekeyRuns } from '../rekeyRuns';

function page() {
  const seen = { reloads: 0 };
  const runs = new RekeyRuns(() => void (seen.reloads += 1));
  const start = (id: string) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    return { done: runs.run(id, () => promise), resolve, reject };
  };
  return { seen, runs, start };
}

it('reloads once, after the last one is done', async () => {
  const { seen, start } = page();
  const [first, second] = [start('a'), start('b')];
  first.resolve();
  await first.done;
  expect(seen.reloads).toBe(0);
  second.resolve();
  await second.done;
  expect(seen.reloads).toBe(1);
});

it('lets the one that failed say so and be tried again, and still shows the others', async () => {
  const { seen, runs, start } = page();
  const [first, second] = [start('a'), start('b')];
  first.resolve();
  await first.done;
  second.reject(new Error('offline'));
  await expect(second.done).rejects.toThrow('offline');
  expect(seen.reloads).toBe(1);
  expect([runs.has('a'), runs.has('b')]).toEqual([true, false]);
});

it('stays as it is when none worked', async () => {
  const { seen, start } = page();
  const only = start('a');
  only.reject(new Error('offline'));
  await expect(only.done).rejects.toThrow('offline');
  expect(seen.reloads).toBe(0);
});
