import { describe, expect, it } from 'vitest';
import { otherHits, unfilteredHits } from '../otherHits';

type Filter = 'all' | 'open' | 'done' | 'new';
const filters = (['all', 'open', 'done', 'new'] as const).map((value) => ({ value, label: value.toUpperCase() }));
const lists = (sizes: Partial<Record<Filter, number>>) => (filter: Filter) => new Array(sizes[filter] ?? 0).fill(null);

describe('hits under another filter', () => {
  it('names the one filter that holds every hit', () => {
    expect(otherHits('hoard', filters, 'open', lists({ all: 1, done: 1 }))).toEqual({ value: 'done', label: 'DONE', count: 1, more: false });
  });

  it('leads to everything when no single filter holds all hits', () => {
    expect(otherHits('hoard', filters, 'open', lists({ all: 3, done: 2, new: 1 }))).toEqual({ value: 'all', label: 'ALL', count: 3, more: false });
  });

  it('counts only what comes on top of the hits shown', () => {
    expect(otherHits('hoard', filters, 'open', lists({ all: 5, open: 2, done: 3 }))).toEqual({ value: 'all', label: 'ALL', count: 3, more: true });
  });

  it('is silent without words, under the filter that shows everything and when nothing is left out', () => {
    expect(otherHits('  ', filters, 'open', lists({ all: 4 }))).toBeNull();
    expect(otherHits('hoard', filters, 'all', lists({ all: 4, open: 1 }))).toBeNull();
    expect(otherHits('hoard', filters, 'open', lists({ all: 2, open: 2 }))).toBeNull();
    expect(otherHits('hoard', filters, 'open', lists({}))).toBeNull();
  });

  it('never asks for more than the lists of the page: what they hide is not counted', () => {
    const asked: Filter[] = [];
    const seen = [{ hidden: false }];
    const all = [...seen, { hidden: true }, { hidden: true }];
    const hits = otherHits('hoard', filters, 'open', (filter) => {
      asked.push(filter);
      return filter === 'open' ? [] : all.filter((item) => !item.hidden);
    });
    expect(hits?.count).toBe(1);
    expect(new Set(asked).size).toBeLessThanOrEqual(filters.length);
  });
});

describe('hits without any filter', () => {
  it('counts what the filters leave out', () => {
    expect(unfilteredHits('hoard', 0, 2)).toEqual({ label: '', count: 2, more: false });
    expect(unfilteredHits('hoard', 1, 2)).toEqual({ label: '', count: 1, more: true });
  });

  it('is silent without words and when nothing is left out', () => {
    expect(unfilteredHits('', 0, 2)).toBeNull();
    expect(unfilteredHits('hoard', 2, 2)).toBeNull();
  });
});
