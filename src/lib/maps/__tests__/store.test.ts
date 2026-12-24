import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';

const server = vi.hoisted(() => ({
  files: [] as { path: string; bytes: number; storedAt: string }[],
  /** Maps by id with the files they use; null for one that can't be opened */
  maps: {} as Record<string, string[] | null>,
  /** Ids the outline names beyond the loaded maps */
  unseen: [] as string[],
  deleted: [] as string[],
  loads: 0,
  uploadTakes: 0,
}));

vi.mock('../client', () => ({
  fetchMapStorage: () => Promise.resolve({ used: 0, limit: 0, now: '2026-12-24T12:00:00Z', files: server.files }),
  deleteMapFiles: (_: string, paths: string[]) => {
    server.deleted.push(...paths);
    return Promise.resolve();
  },
}));
vi.mock('../upload', async (original) => ({
  ...(await original<object>()),
  uploadMapPicture: () => {
    vi.setSystemTime(Date.now() + server.uploadTakes);
    return Promise.resolve({ width: 1, height: 1, key: '', files: [{ path: 'new', lengths: [1] }] });
  },
}));
vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<object>()),
  fetchCampaignContent: () => {
    server.loads += 1;
    return Promise.resolve(Object.keys(server.maps).map((id) => ({ id })));
  },
  requestContentOutline: () => Promise.resolve([...Object.keys(server.maps), ...server.unseen].map((id) => ({ id, kind: 'map' })).concat({ id: 'q', kind: 'quest' })),
  openCampaignContent: (_: unknown, { id }: { id: string }) => {
    const paths = server.maps[id];
    return Promise.resolve(paths ? { ok: true, value: { payload: { picture: { files: paths.map((path) => ({ path })) } } } } : { ok: false });
  },
  saveCampaignContent: () => Promise.resolve({ id: 'saved' }),
}));

const { createMap, tidyMapFiles } = await import('../store');
const keys = {} as CampaignKeys;
const identity = {} as Identity;
const tidy = () => tidyMapFiles('c', keys, identity);
const old = (path: string) => ({ path, bytes: 1, storedAt: '2026-12-22T12:00:00Z' });
const young = (path: string) => ({ path, bytes: 1, storedAt: '2026-12-24T09:00:00Z' });

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(server, { files: [], maps: {}, unseen: [], deleted: [], loads: 0, uploadTakes: 0 });
  return () => vi.useRealTimers();
});

describe('tidyMapFiles', () => {
  it('deletes only old files no map uses, whatever the clock of the device says', async () => {
    vi.setSystemTime(new Date('2027-06-01T00:00:00Z'));
    Object.assign(server, { files: [old('gone'), old('used'), young('running')], maps: { a: ['used'] } });
    expect(await tidy()).toBe(1);
    expect(server.deleted).toEqual(['gone']);
  });

  it('loads no map when no file is old enough', async () => {
    server.files = [young('running')];
    expect(await tidy()).toBe(0);
    expect(server.loads).toBe(0);
  });

  it('deletes nothing while a map can not be opened or was not loaded', async () => {
    Object.assign(server, { files: [old('gone')], maps: { a: null } });
    expect(await tidy()).toBe(0);
    Object.assign(server, { maps: { a: ['used'] }, unseen: ['b'] });
    expect(await tidy()).toBe(0);
    expect(server.deleted).toEqual([]);
  });
});

describe('createMap', () => {
  const create = () => createMap({ campaignId: 'c', title: 'a', folder: '', picture: new Blob([]) }, keys, identity);

  it('saves the map after its files', async () => {
    expect((await create()).map.picture.files).toHaveLength(1);
    expect(server.deleted).toEqual([]);
  });

  it('gives up an upload that took so long that its files may be tidied up', async () => {
    server.uploadTakes = 13 * 60 * 60 * 1000;
    await expect(create()).rejects.toMatchObject({ problem: 'failed' });
    expect(server.deleted).toEqual(['new']);
  });
});
