import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../campaign/keys';
import type { Identity } from '../../../crypto/identity';

const world = vi.hoisted(() => ({ kinds: [] as string[], drawn: [] as { id: string; mapId: string; files: number; old: number }[], maps: [] as { id: string; files: string[] }[], sent: [] as unknown[], loads: 0, refuse: null as Error | null }));
vi.mock('../../../campaignContent/client', () => ({ fetchContentOutline: () => Promise.resolve(world.kinds.map((kind) => ({ kind }))) }));
vi.mock('../../marksStore', () => ({
  loadMaps: () => {
    world.loads += 1;
    return Promise.resolve({ maps: world.maps.map(({ id, files }) => ({ id, map: { handle: { revision: 7 }, payload: { picture: { files: files.map((path) => ({ path })) } } } })) });
  },
}));
vi.mock('../client', async (original) => ({
  ...(await original<object>()),
  fetchDrawnFiles: () => Promise.resolve(world.drawn),
  sendDrawingAction: (_: string, action: unknown) => (world.refuse ? Promise.reject(world.refuse) : Promise.resolve(void world.sent.push(action))),
}));

const { DrawingRequestError } = await import('../client');
const { tidyDrawnMaps } = await import('../leftovers');
const run = () => tidyDrawnMaps('c', {} as CampaignKeys, {} as Identity);

beforeEach(() => void Object.assign(world, { kinds: ['map', 'map_drawing'], drawn: [{ id: 'd', mapId: 'm', files: 3, old: 1 }], maps: [{ id: 'm', files: ['a', 'b'] }], sent: [], loads: 0, refuse: null }));

describe('files that stayed behind', () => {
  it('go, and those of the picture in force stay', async () => {
    await run();
    expect(world.sent).toEqual([{ action: 'tidy', drawingId: 'd', mapId: 'm', revision: 7, keep: ['a', 'b'], replaced: [] }]);
  });

  it('are not looked for without a drawing, and nothing is opened without old files', async () => {
    world.kinds = ['map'];
    await run();
    Object.assign(world, { kinds: ['map_drawing'], drawn: [{ id: 'd', mapId: 'm', files: 9, old: 0 }] });
    await run();
    expect([world.loads, world.sent]).toEqual([0, []]);
  });

  it('are left alone when the map can not be opened or has no more files than it needs', async () => {
    world.drawn = [{ id: 'd', mapId: 'other', files: 9, old: 9 }, { id: 'e', mapId: 'm', files: 2, old: 2 }];
    await run();
    expect(world.sent).toEqual([]);
  });

  it('wait for the next run when refused, and other failures are told', async () => {
    for (const status of [403, 409]) {
      world.refuse = new DrawingRequestError(status, '');
      await expect(run()).resolves.toBeUndefined();
    }
    world.refuse = new DrawingRequestError(500, '');
    await expect(run()).rejects.toMatchObject({ status: 500 });
  });
});
