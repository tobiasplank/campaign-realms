/** An article and its entry in the world register are written together, and never one that players would have to be kept from */
import { describe, expect, it, vi } from 'vitest';

const { calls, store } = vi.hoisted(() => ({ calls: [] as string[], store: { broken: false, nodes: [] as unknown[] } }));
vi.mock('../../../src/lib/wiki/store', () => ({
  loadWiki: async () => ({ items: [], fragmentIds: new Set() }),
  fetchWikiRecipients: async () => ({}),
  saveWikiEntry: async () => {
    if (store.broken) throw new Error('broken');
    calls.push('article');
  },
}));
vi.mock('../../../src/lib/world', async (original) => ({
  ...(await original<typeof import('../../../src/lib/world')>()),
  loadWorldNodes: async () => store.nodes,
  saveWorldNode: async (input: { title: string; wikiId: string | null }, _previous: unknown, _keys: unknown, _identity: unknown, options: { rowLocked?: boolean }) => void calls.push(`node${options.rowLocked ? ' locked' : ''}${input.wikiId ? '' : ' without article'}`),
}));

import { parseCodexArgs, writeCodexArticle } from '../tools/codex';
import { HIDDEN_LINK_TEXT } from '../tools/worldPlan';
import type { WorldNode } from '../../../src/lib/world';
import type { OpenCampaign } from '../session';

const MILL = '01a27ba8-2671-7c3b-a5cf-6b4bcb4ff664';
const open = { summary: { id: 'c' } } as unknown as OpenCampaign;
const mill = (visibility: 'gm' | 'party'): WorldNode => ({ id: MILL, visibility, updatedAt: '', payload: { v: 1, title: 'Mill', type: 'building', parentId: null, summary: '', wikiId: null } });
const write = (visibility: 'gm' | 'party', article?: 'gm' | 'party') => {
  calls.length = 0;
  return writeCodexArticle(open, { nodes: [mill(visibility)], readers: () => visibility }, parseCodexArgs({ title: 'Mill', type: 'building', text: 'Old stones.', worldId: MILL, ...(article ? { visibility: article } : {}) }));
};

describe('linking an article to a world node', () => {
  it('writes nothing when players would have to be kept from the article', async () => {
    await expect(write('party')).rejects.toThrow(HIDDEN_LINK_TEXT);
    expect(calls).toEqual([]);
  });

  it('writes the node, then the article, without ever touching hidden links', async () => {
    await write('party', 'party');
    expect(calls).toEqual(['node locked', 'article']);
    await write('gm');
    expect(calls).toEqual(['node locked', 'article']);
  });

  it('takes the article back from the node when it could not be written', async () => {
    store.broken = true;
    store.nodes = [{ ...mill('gm'), payload: { ...mill('gm').payload, wikiId: 'x' } }];
    await expect(write('gm')).rejects.toThrow('broken');
    store.broken = false;
    expect(calls).toEqual(['node locked', 'node locked without article']);
  });
});

describe('an article without a named node', () => {
  const about = (input: Record<string, unknown>, nodes: WorldNode[] = []) => {
    calls.length = 0;
    return writeCodexArticle(open, { nodes, readers: () => undefined }, parseCodexArgs({ title: 'Mill', type: 'building', text: 'Old stones.', ...input }));
  };

  it('gets a new entry when it is about a place, organization or person', async () => {
    const { id, node } = await about({ visibility: 'party' });
    expect(node).toMatchObject({ visibility: 'party', payload: { title: 'Mill', type: 'building', wikiId: id } });
    expect(calls).toEqual(['node locked', 'article']);
    expect((await about({ type: 'lore' })).worldId).toBeNull();
    expect(calls).toEqual(['article']);
  });

  it('asks which one is meant when an entry has the name', async () => {
    await expect(about({}, [mill('gm')])).rejects.toThrow(`Pass worldId ${MILL}`);
    expect(calls).toEqual([]);
    await about({ allowDuplicate: true }, [mill('gm')]);
    expect(calls).toEqual(['node locked', 'article']);
  });
});
