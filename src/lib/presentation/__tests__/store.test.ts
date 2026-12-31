import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeptPicture, Opened } from '../store';

const saved = vi.fn();
const fetched = vi.fn();
const opened = vi.fn();
const upload = vi.fn();
const removed = vi.fn();
const row = vi.fn();
const gone = vi.fn();
vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<typeof import('../../campaignContent/client')>()),
  saveCampaignContent: (_kinds: unknown, input: unknown) => saved(input),
  fetchCampaignContent: (_id: string, kinds: string[]) => fetched(kinds),
  openCampaignContent: () => opened(),
  requestContentRow: () => row(),
  deleteCampaignContent: (_campaign: string, content: string) => gone(content),
}));
vi.mock('../../campaign/sessionsClient', () => ({ fetchRunningSession: async () => null }));
const mapGone = vi.fn();
vi.mock('../../wiki/images', async (original) => ({ ...(await original<typeof import('../../wiki/images')>()), deleteWikiImage: async (path: string) => mapGone(path) }));
vi.mock('../pictures', () => ({ uploadPicture: () => upload(), deletePictureFiles: (files: unknown) => removed(files) }));

const { changeStage, deletePictures, enqueueRows, keepPicture, showPicture, takeOff } = await import('../store');
const { ContentRequestError } = await import('../../campaignContent/client');
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const context = { campaignId: id(1), keys: {}, identity: {} } as unknown as Opened;
const files = { image: { path: 'a' }, preview: { path: 'b' } };
const file = new Blob(['x']);

beforeEach(() => {
  vi.resetAllMocks();
  upload.mockResolvedValue(files);
  saved.mockImplementation(async (input: { id?: string }) => ({ id: input.id, revision: 1 }));
});

describe('storing a chosen picture', () => {
  const kept = (): { current: KeptPicture | null } => ({ current: null });
  const onTable = (line?: string) => {
    fetched.mockResolvedValue([{}]);
    opened.mockResolvedValue({ ok: true, value: { kind: 'stage', payload: { v: 1, shown: { type: 'picture', id: shownId, line }, session: null, today: [] } }, handle: {} });
  };
  let shownId = id(1);
  const lost = () => new TypeError('Failed to fetch');

  it('goes on from the stored one when showing it failed', async () => {
    const state = kept();
    const first = await keepPicture(context, file, { line: 'The road' }, state);
    onTable();
    expect(await keepPicture(context, file, { line: 'The road' }, state)).toBe(first);
    expect([upload.mock.calls.length, saved.mock.calls.length]).toEqual([1, 1]);
  });

  it('stores another file as a picture of its own', async () => {
    const state = kept();
    const first = await keepPicture(context, file, {}, state);
    expect((await keepPicture(context, new Blob(['y']), {}, state)).id).not.toBe(first.id);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('takes the files back only when the picture was surely not stored', async () => {
    saved.mockRejectedValue(new ContentRequestError(403, ''));
    const state = kept();
    await expect(keepPicture(context, file, {}, state)).rejects.toThrow();
    expect(removed).toHaveBeenCalledWith(files);
    expect(state.current).toBeNull();
  });

  it('finds the picture whose answer got lost instead of storing a second one', async () => {
    const state = kept();
    saved.mockRejectedValueOnce(lost());
    await expect(keepPicture(context, file, { line: 'The road' }, state)).rejects.toThrow();
    expect(removed).not.toHaveBeenCalled();
    row.mockResolvedValue({ updatedAt: 'now' });
    opened.mockResolvedValueOnce({ ok: true, value: { kind: 'scene_picture', payload: { v: 1, ...files, line: 'The road' } }, handle: { revision: 1 } });
    fetched.mockResolvedValue([]);
    expect((await keepPicture(context, file, { line: 'The road' }, state)).id).toBe(saved.mock.calls[0]?.[0].id);
    expect([upload.mock.calls.length, saved.mock.calls.length]).toEqual([1, 1]);
  });

  it('stores it under the same id when the server never got it, and keeps the files of an id in use', async () => {
    const state = kept();
    saved.mockRejectedValueOnce(lost());
    await expect(keepPicture(context, file, {}, state)).rejects.toThrow();
    row.mockResolvedValue(null);
    saved.mockRejectedValueOnce(new ContentRequestError(409, '', true));
    await expect(keepPicture(context, file, {}, state)).rejects.toThrow();
    expect(removed).not.toHaveBeenCalled();
    fetched.mockResolvedValue([]);
    await keepPicture(context, file, {}, state);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(new Set(saved.mock.calls.map(([input]) => input.id)).size).toBe(1);
  });

  it('remembers new words that were stored although the table did not follow', async () => {
    const state = kept();
    const first = await keepPicture(context, file, {}, state);
    shownId = first.id;
    fetched.mockRejectedValueOnce(lost());
    await expect(keepPicture(context, file, { line: 'The bridge' }, state)).rejects.toThrow();
    expect(saved.mock.lastCall?.[0]).toMatchObject({ previous: first.handle, payload: { ...files, line: 'The bridge' } });
    onTable();
    await keepPicture(context, file, { line: 'The bridge' }, state);
    // Third save: the table, not the picture again
    expect(saved.mock.calls.map(([input]) => input.kind)).toEqual(['scene_picture', 'scene_picture', 'stage']);
  });
});

describe('the queue', () => {
  const holding = (count: number) => {
    fetched.mockResolvedValue([{}]);
    opened.mockResolvedValue({ ok: true, value: { kind: 'stage_queue', payload: { v: 1, items: Array.from({ length: count }, (_, n) => id(n + 100)) } }, handle: {} });
  };
  it('says whether the picture found room', async () => {
    holding(99);
    expect(await enqueueRows(context, [id(2)])).toBe(1);
    holding(100);
    saved.mockClear();
    expect(await enqueueRows(context, [id(2)])).toBe(0);
    expect(saved).not.toHaveBeenCalled();
    expect(await enqueueRows(context, [id(100)])).toBe(1);
  });
});

describe('what the DM decides while showing', () => {
  const payload = { v: 1, ...files } as unknown as Parameters<typeof showPicture>[2];
  it.each([
    ['as the picture is set', { ...payload, once: true as const }, undefined, 0],
    ['once, against its setting', payload, true, 0],
    ['to look at again, against its setting', { ...payload, once: true as const }, false, 1],
  ])('%s', async (_how, picture, once, kept) => {
    fetched.mockResolvedValue([]);
    const stage = await showPicture(context, id(5), picture, once);
    expect([stage.shown?.id, stage.today.length]).toEqual([id(5), kept]);
  });
});

describe('deleting several pictures', () => {
  it('clears table, queue and albums in one step each, then rows and files', async () => {
    const rows: Record<string, unknown> = {
      stage: { v: 1, shown: { id: id(1) }, session: null, today: [{ id: id(2) }, { id: id(3) }] },
      stage_queue: { v: 1, items: [id(1), id(3)] },
      picture_albums: { v: 1, albums: [{ id: id(9), name: 'Mill', items: [id(2), id(3)] }] },
    };
    let kind = '';
    fetched.mockImplementation(async ([asked]: string[]) => [{ kind: (kind = asked ?? '') }]);
    opened.mockImplementation(async () => ({ ok: true, value: { kind, payload: rows[kind] }, handle: {} }));
    await deletePictures(context, [id(1), id(2)].map((one) => ({ id: one, payload: files as never })));
    expect(saved.mock.calls.map(([input]) => [input.kind, input.payload])).toEqual([
      ['stage', { v: 1, shown: null, session: null, today: [{ id: id(3) }] }],
      ['stage_queue', { v: 1, items: [id(3)] }],
      ['picture_albums', { v: 1, albums: [{ id: id(9), name: 'Mill', items: [id(3)] }] }],
    ]);
    expect(gone.mock.calls.flat()).toEqual([id(1), id(2)]);
    expect(removed).toHaveBeenCalledTimes(2);
  });

  it('goes on when the albums can not be opened, and stops when they could not be stored', async () => {
    const albums = { v: 1, albums: [{ id: id(9), name: 'Mill', items: [id(1)] }] };
    const answers = (last: unknown) => {
      fetched.mockImplementation(async ([kind]: string[]) => (kind === 'picture_albums' ? [{}] : []));
      opened.mockResolvedValue(last);
    };
    const one = [{ id: id(1), payload: files as never }];
    answers({ ok: false, reason: 'locked' });
    await deletePictures(context, one);
    expect(gone.mock.calls.flat()).toEqual([id(1)]);
    answers({ ok: true, value: { kind: 'picture_albums', payload: albums }, handle: {} });
    saved.mockRejectedValue(new ContentRequestError(403, ''));
    await expect(deletePictures(context, one)).rejects.toThrow();
    expect(gone).toHaveBeenCalledTimes(1);
  });
});

describe('deleting a quest or document that is presented', () => {
  it('clears the table and the queue, and writes nothing when it stands nowhere', async () => {
    const rows: Record<string, unknown> = { stage: { v: 1, shown: { type: 'paper', id: id(1) }, session: null, today: [] }, stage_queue: { v: 1, items: [id(1), id(3)] } };
    let kind = '';
    fetched.mockImplementation(async ([asked]: string[]) => [{ kind: (kind = asked ?? '') }]);
    opened.mockImplementation(async () => ({ ok: true, value: { kind, payload: rows[kind] }, handle: {} }));
    await takeOff(context, id(7));
    expect(saved).not.toHaveBeenCalled();
    await takeOff(context, id(1));
    expect(saved.mock.calls.map(([input]) => [input.kind, input.payload])).toEqual([
      ['stage', { v: 1, shown: null, session: null, today: [] }],
      ['stage_queue', { v: 1, items: [id(3)] }],
    ]);
  });

  it('goes on when the table can not be read, and stops when it could not be cleared', async () => {
    fetched.mockResolvedValue([{}]);
    opened.mockResolvedValue({ ok: false, reason: 'locked' });
    await takeOff(context, id(1));
    opened.mockResolvedValue({ ok: true, value: { kind: 'stage', payload: { v: 1, shown: { type: 'paper', id: id(1) }, session: null, today: [] } }, handle: {} });
    saved.mockRejectedValue(new ContentRequestError(403, ''));
    await expect(takeOff(context, id(1))).rejects.toThrow();
  });
});

describe('the picture of a map', () => {
  const lying = { type: 'map', id: id(7), at: '2026-12-31T18:00:00.000Z', image: { path: 'map-a' }, state: id(8) };
  const table = () => {
    fetched.mockResolvedValue([{}]);
    opened.mockResolvedValue({ ok: true, value: { kind: 'stage', payload: { v: 1, shown: lying, session: null, today: [] } }, handle: {} });
  };

  it('goes once it no longer lies on the table', async () => {
    table();
    await changeStage(context, (stage) => ({ ...stage, shown: null }));
    expect(mapGone.mock.calls).toEqual([['map-a']]);
  });

  it('stays while it lies there, and when the table could not be stored', async () => {
    table();
    await changeStage(context, (stage) => ({ ...stage, session: id(9) }));
    saved.mockRejectedValue(new ContentRequestError(403, ''));
    await expect(changeStage(context, (stage) => ({ ...stage, shown: null }))).rejects.toThrow();
    expect(mapGone).not.toHaveBeenCalled();
  });

  it('is taken off by all ids it may lie there with before the map is deleted', async () => {
    fetched.mockImplementation(async ([kind]: string[]) => (kind === 'stage' ? [{}] : []));
    opened.mockResolvedValue({ ok: true, value: { kind: 'stage', payload: { v: 1, shown: lying, session: null, today: [] } }, handle: {} });
    await takeOff(context, id(5), [id(6), id(7)]);
    expect(saved.mock.calls[0][0].payload.shown).toBeNull();
    expect(mapGone).toHaveBeenCalledWith('map-a');
  });
});
