import { describe, expect, it } from 'vitest';
import { appended } from '../tools/journal';
import { nextSort } from '../tools/planning';
import { involvedOf } from '../tools/quests';
import { textList, count, InputError } from '../input';
import type { WorldNode } from '../../../src/lib/world';

const node = (id: string, title: string): WorldNode => ({ id, visibility: 'gm', updatedAt: '2026-12-15T10:00:00Z', payload: { v: 1, title, type: 'person', parentId: null, summary: '', wikiId: null } });

describe('assistant writing tools (plan MCP server, M2)', () => {
  it('appends text with a blank line and refuses to pass the limit', () => {
    expect(appended('', ' First ')).toBe('First');
    expect(appended('Old\n', 'New')).toBe('Old\n\nNew');
    expect(appended('abc', 'de', 6)).toBeNull();
  });

  it('sorts new planning entries after the others', () => {
    expect(nextSort([])).toBe(0);
    expect(nextSort([3, 1])).toBe(4);
  });

  it('names involved world nodes and rejects unknown ids', () => {
    const nodes = [node('a', 'Mira'), node('b', 'Thorn')];
    expect(involvedOf(['b'], nodes, 'rival')).toEqual([{ ref: 'world:b', name: 'Thorn', role: 'rival' }]);
    expect(involvedOf(['c'], nodes, 'support')).toBeNull();
  });

  it('reads bounded lists and whole numbers', () => {
    expect(textList({ list: [' a ', 'b'] }, 'list', 3, 5)).toEqual(['a', 'b']);
    expect(textList({}, 'list', 3, 5)).toEqual([]);
    expect(() => textList({ list: ['a', 'b', 'c', 'd'] }, 'list', 3, 5)).toThrow(InputError);
    expect(() => textList({ list: [''] }, 'list', 3, 5)).toThrow(InputError);
    expect(count({ xp: 50 }, 'xp', 100)).toBe(50);
    expect(() => count({ xp: 1.5 }, 'xp', 100)).toThrow(InputError);
    expect(() => count({ xp: -1 }, 'xp', 100)).toThrow(InputError);
  });
});
