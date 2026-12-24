/** An article for DM roles is never written for a node every member reads: no article may be left without its node */
import { describe, expect, it, vi } from 'vitest';

const { calls } = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('../../../src/lib/wiki/store', () => ({
  loadWiki: async () => ({ items: [], fragmentIds: new Set() }),
  fetchWikiRecipients: async () => ({}),
  saveWikiEntry: async () => void calls.push('article'),
}));
vi.mock('../../../src/lib/world', async (original) => ({
  ...(await original<typeof import('../../../src/lib/world')>()),
  contentVisibility: async () => new Map(),
  saveWorldNode: async (_input: unknown, _previous: unknown, _keys: unknown, _identity: unknown, options: { rowLocked?: boolean }) => void calls.push(`node${options.rowLocked ? ' locked' : ''}`),
}));

import { parseCodexArgs, writeCodexArticle } from '../tools/codex';
import { HIDDEN_LINK_TEXT } from '../tools/world';
import type { WorldNode } from '../../../src/lib/world';
import type { OpenCampaign } from '../session';

const MILL = '01a27ba8-2671-7c3b-a5cf-6b4bcb4ff664';
const open = { summary: { id: 'c' } } as unknown as OpenCampaign;
const mill = (visibility: 'gm' | 'party'): WorldNode => ({ id: MILL, visibility, updatedAt: '', payload: { v: 1, title: 'Mill', type: 'building', parentId: null, summary: '', wikiId: null } });
const write = (visibility: 'gm' | 'party', article?: 'gm' | 'party') => {
  calls.length = 0;
  return writeCodexArticle(open, [mill(visibility)], parseCodexArgs({ title: 'Mill', type: 'building', text: 'Old stones.', worldId: MILL, ...(article ? { visibility: article } : {}) }));
};

describe('linking an article to a world node', () => {
  it('writes nothing when players would have to be kept from the article', async () => {
    await expect(write('party')).rejects.toThrow(HIDDEN_LINK_TEXT);
    expect(calls).toEqual([]);
  });

  it('writes the article, then the node, without ever touching hidden links', async () => {
    await write('party', 'party');
    expect(calls).toEqual(['article', 'node locked']);
    await write('gm');
    expect(calls).toEqual(['article', 'node locked']);
  });
});
