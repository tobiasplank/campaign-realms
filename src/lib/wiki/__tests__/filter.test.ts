import { describe, expect, it } from 'vitest';
import { emptyWikiDoc } from '../doc';
import { filterCount, NO_FILTER, passesFilter, shownTo } from '../filter';
import type { WikiItem } from '../graph';

const item = (id: string, more: Partial<WikiItem['payload']> = {}, visibility: WikiItem['visibility'] = 'party'): WikiItem => ({
  id,
  code: id,
  visibility,
  payload: { v: 1, lineageId: id, title: id, type: 'person', links: {}, doc: emptyWikiDoc(), ...more },
  updatedAt: '',
});
const entries = [item('a', { status: 'alive' }), item('b', { status: 'missing' }), item('c', { type: 'city' }, 'gm'), item('d', { audience: 'dm' }, 'gm')];
const shown = (filter: Partial<typeof NO_FILTER>) => entries.filter((entry) => passesFilter(entry, { ...NO_FILTER, ...filter }, new Set(['b', 'c']))).map((entry) => entry.id);

describe('the filter of the wiki', () => {
  it('shows everything without a choice', () => {
    expect(shown({})).toEqual(['a', 'b', 'c', 'd']);
    expect(filterCount(NO_FILTER)).toBe(0);
  });

  it('narrows by each question, and by several at once', () => {
    expect(shown({ type: 'person' })).toEqual(['a', 'b', 'd']);
    expect(shown({ status: 'missing' })).toEqual(['b']);
    expect(shown({ onlyNew: true })).toEqual(['b', 'c']);
    expect(shown({ onlyNew: true, type: 'city' })).toEqual(['c']);
    expect(filterCount({ ...NO_FILTER, onlyNew: true, type: 'city' })).toBe(2);
  });

  it('counts an entry for some members as such', () => {
    expect(shownTo(entries[3])).toBe('selected');
    expect(shown({ visibility: 'gm' })).toEqual(['c']);
    expect(shown({ visibility: 'selected' })).toEqual(['d']);
  });
});
