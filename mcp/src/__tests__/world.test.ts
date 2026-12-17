import { describe, expect, it } from 'vitest';
import { describeNodes, findDuplicate, sameName } from '../tools/world';
import type { WorldNode } from '../../../src/lib/world';

const node = (id: string, title: string, type: WorldNode['payload']['type'], parentId: string | null = null): WorldNode => ({
  id,
  visibility: 'gm',
  updatedAt: '2026-12-15T10:00:00Z',
  payload: { v: 1, title, type, parentId, summary: '', wikiId: null },
});

describe('world register tools (plan MCP server, M1)', () => {
  it('compares names without case, accents and extra spaces', () => {
    expect(sameName('Grauwasser', ' grauwasser ')).toBe(true);
    expect(sameName('Café  Nord', 'cafe nord')).toBe(true);
    expect(sameName('Nord', 'Süd')).toBe(false);
  });

  it('finds a duplicate only in the same kind', () => {
    const nodes = [node('a', 'Greywater', 'city'), node('b', 'The Guild', 'organization')];
    expect(findDuplicate(nodes, 'greywater', 'village')?.id).toBe('a');
    expect(findDuplicate(nodes, 'Greywater', 'person')).toBeNull();
    expect(findDuplicate(nodes, 'the guild', 'military')?.id).toBe('b');
  });

  it('describes nodes with id, type, visibility and parent', () => {
    expect(describeNodes([node('a', 'Aldmere', 'continent'), node('b', 'Greywater', 'city', 'a')])).toBe('- a: "Aldmere" (continent, gm)\n- b: "Greywater" (city, gm) in "Aldmere"');
  });
});
