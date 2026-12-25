/** When DM roles hear that something hidden can still be read (hidingWatch.ts) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hidingWatch, STILL_HIDING_MS } from '../hidingWatch';

const said: string[] = [];
const watch = () =>
  hidingWatch<'quests' | 'shops'>({
    hiding: (where, names) => said.push(`hiding ${where}: ${names.join()}`),
    settled: (where) => said.push(`settled ${where}`),
    failed: (where, names) => said.push(`failed ${where}: ${names.join()}`),
  });
const taking = (ms: number, names: string[], failed: string[] = []) => (onHiding: (names: string[]) => void) => {
  onHiding(names);
  return new Promise<string[]>((resolve) => setTimeout(() => resolve(failed), ms));
};

beforeEach(() => {
  said.length = 0;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('hiding links', () => {
  it('says nothing when it is done quickly, or when players read nothing hidden', async () => {
    const run = watch();
    for (const step of [taking(STILL_HIDING_MS - 1, ['The mill']), taking(STILL_HIDING_MS * 3, [])]) {
      const done = run('quests', step);
      await vi.runAllTimersAsync();
      await done;
    }
    expect(said).toEqual([]);
  });

  it('says once that it still runs, and takes it back when it is stored', async () => {
    const done = watch()('quests', (onHiding) => {
      onHiding(['The mill']);
      // The next try finds it still there
      setTimeout(() => onHiding(['The mill']), 3000);
      return taking(STILL_HIDING_MS * 3, [])(onHiding);
    });
    await vi.advanceTimersByTimeAsync(STILL_HIDING_MS - 1);
    expect(said).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(said).toEqual(['hiding quests: The mill']);
    await vi.runAllTimersAsync();
    await done;
    expect(said).toEqual(['hiding quests: The mill', 'settled quests']);
  });

  it('gives way to what could not be stored, told once until it works again', async () => {
    const run = watch();
    const go = async (where: 'quests' | 'shops', failed: string[]) => {
      const done = run(where, taking(STILL_HIDING_MS + 1, ['The mill'], failed));
      await vi.runAllTimersAsync();
      await done;
    };
    await go('quests', ['The mill']);
    expect(said.splice(0)).toEqual(['hiding quests: The mill', 'settled quests', 'failed quests: The mill']);
    await go('quests', ['The mill']);
    expect(said.splice(0)).toEqual([]);
    await go('shops', ['The mill']);
    expect(said.splice(0)).toHaveLength(3);
    await go('quests', []);
    await go('quests', ['The mill']);
    expect(said).toContain('failed quests: The mill');
  });

  it('stays when the run breaks off, until a later one is through', async () => {
    const run = watch();
    const broken = run('quests', async (onHiding) => {
      onHiding(['The mill']);
      await new Promise((resolve) => setTimeout(resolve, STILL_HIDING_MS + 1));
      throw new Error('offline');
    }).catch(() => undefined);
    await vi.runAllTimersAsync();
    await broken;
    expect(said).toEqual(['hiding quests: The mill']);
    await run('quests', async () => []);
    expect(said.at(-1)).toBe('settled quests');
  });
});
