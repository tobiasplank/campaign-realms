/** What readers see of the place of a notice board (boardDraft.ts) */
import { describe, expect, it } from 'vitest';
import type { OpenBoard } from '../../../lib/quests/places';
import type { OpenShop } from '../../../lib/shops';
import { buildWorldGraph, type WorldNode } from '../../../lib/world';
import { HIDDEN_LINK } from '../../../lib/world/links';
import { boardPlaceLabel } from '../boardDraft';

const TOWN = '01900000-0000-7000-8000-000000000001';
const node = { id: TOWN, visibility: 'party', payload: { v: 1, title: 'Reedford', type: 'city', parentId: null, summary: '', wikiId: null } } as unknown as WorldNode;
const graph = buildWorldGraph([node], 'en');
const board = (worldId: string | null, shopId?: string) => ({ id: 'b', payload: { worldId, shopId } }) as unknown as OpenBoard;
const shops = [{ id: 's', payload: { name: 'Forge', worldId: TOWN }, secret: null }] as unknown as OpenShop[];

describe('the place of a notice board', () => {
  it('is named, unknown or none', () => {
    expect(boardPlaceLabel(graph, board(TOWN), [], 'Unknown place')).toBe('Reedford');
    expect(boardPlaceLabel(graph, board(HIDDEN_LINK), [], 'Unknown place')).toBe('Unknown place');
    expect(boardPlaceLabel(graph, board(HIDDEN_LINK, 's'), shops, 'Unknown place')).toBe('Forge · Unknown place');
    expect(boardPlaceLabel(graph, board(null), [], 'Unknown place')).toBeNull();
  });

  it('claims nothing while the world is not loaded', () => {
    expect(boardPlaceLabel(null, board(TOWN), [], 'Unknown place')).toBeNull();
  });
});
