/** The list of drawings: one that can't be opened is named, not left out */
import { beforeEach, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../campaign/keys';
import type { Identity } from '../../../crypto/identity';

vi.mock('../../../campaignContent/client', async (original) => ({
  ...(await original<object>()),
  fetchCampaignContent: () => Promise.resolve([{ id: 'open' }, { id: 'sealed' }, { id: 'damaged' }]),
  openCampaignContent: (_: unknown, { id }: { id: string }) => (id === 'damaged' ? Promise.reject(new Error('broken')) : Promise.resolve(id === 'open' ? { ok: true, value: { payload: { key: 'k' } } } : { ok: false })),
}));
vi.mock('../client', async (original) => ({
  ...(await original<object>()),
  fetchDrawings: () => Promise.resolve([{ id: 'open', mapId: null }, { id: 'sealed', mapId: 'map' }, { id: 'damaged', mapId: null }]),
  fetchDrawingSettings: () => Promise.resolve({ title: 'Old mill' }),
}));
const { loadDrafts, loadDrawings } = await import('../drawings');

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));

it('tells drawings that can not be opened from those that are gone', async () => {
  const { drawings, locked } = await loadDrawings('c', {} as CampaignKeys, {} as Identity);
  expect(drawings).toEqual([{ id: 'open', key: 'k', mapId: null }]);
  expect(locked).toEqual([{ id: 'sealed', mapId: 'map' }, { id: 'damaged', mapId: null }]);
  // As drafts they stay in the list without a title, so they can be deleted
  expect(await loadDrafts('c', [...drawings, ...locked])).toEqual([{ id: 'open', mapId: null, title: 'Old mill' }, { id: 'damaged', mapId: null, title: null }]);
});
