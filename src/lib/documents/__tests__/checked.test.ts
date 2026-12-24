import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { documentsChecked } from '../checked';

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('window', { sessionStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) } });
});
afterEach(() => vi.unstubAllGlobals());

it('looks once per tab and campaign, and again after giving', () => {
  const checked = documentsChecked('a');
  expect(checked.isDone()).toBe(false);
  checked.settle(checked.read());
  expect([checked.isDone(), documentsChecked('b').isDone()]).toEqual([true, false]);
  checked.forget();
  expect(checked.isDone()).toBe(false);
});

it('does not count when a document was given meanwhile', () => {
  const checked = documentsChecked('a');
  const before = checked.read();
  checked.forget();
  checked.settle(before);
  expect(checked.isDone()).toBe(false);
});

it('looks each time without storage', () => {
  vi.stubGlobal('window', {});
  const checked = documentsChecked('a');
  checked.forget();
  checked.settle(checked.read());
  expect(checked.isDone()).toBe(false);
});
