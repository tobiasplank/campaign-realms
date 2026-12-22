import { describe, expect, it } from 'vitest';
import { appended, quickTitles } from '../tools/journal';
import { nextSort } from '../tools/planning';
import { involvedOf } from '../tools/quests';
import { textList, count, InputError, only } from '../input';
import { GUIDE, INSTRUCTIONS } from '../guide';
import type { WorldNode } from '../../../src/lib/world';

const node = (id: string, title: string): WorldNode => ({ id, visibility: 'gm', updatedAt: '2026-12-15T10:00:00Z', payload: { v: 1, title, type: 'person', parentId: null, summary: '', wikiId: null } });

describe('assistant writing tools (plan MCP server, M2)', () => {
  it('names unknown arguments and what to use instead', () => {
    expect(() => only({ a: 1 }, ['a'])).not.toThrow();
    expect(() => only({ a: 1, age: '3', x: 1 }, ['a', 'details'], { age: 'use "details".' })).toThrow('Nothing was done. Unknown: "age", "x". "age": use "details". Allowed: a, details.');
  });

  it('explains the ways that were misunderstood', () => {
    for (const tool of ['homebrew_read', 'homebrew_update', 'quest_update', 'session_backfill', 'character_update']) expect(GUIDE).toContain(tool);
    expect(INSTRUCTIONS).toContain('homebrew_update');
  });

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

  it('titles new quick note entries as the cockpit does, in the member\'s language', async () => {
    const de = await quickTitles('de');
    expect(de.day(new Date('2026-12-16T10:00:00Z'))).toBe('Notizen, 16. Dez. 2026');
    expect(de.session('2026-12-16T18:00:00Z')).toContain('16. Dez. 2026');
    const en = await quickTitles('en');
    expect(en.day(new Date('2026-12-16T10:00:00Z'))).toBe('Notes, Dec 16, 2026');
  });
});
