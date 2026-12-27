import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Opened } from '../store';

const saved = vi.fn();
const fetched = vi.fn();
const opened = vi.fn();
const upload = vi.fn();
const removed = vi.fn();
vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<typeof import('../../campaignContent/client')>()),
  saveCampaignContent: (_kinds: unknown, input: unknown) => saved(input),
  fetchCampaignContent: (_id: string, kinds: string[]) => fetched(kinds),
  openCampaignContent: () => opened(),
}));
vi.mock('../pictures', () => ({ uploadPicture: () => upload(), deletePictureFiles: (files: unknown) => removed(files) }));

const { enqueuePicture, keepPicture } = await import('../store');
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
  it('goes on from the stored one when showing it failed', async () => {
    const first = await keepPicture(context, file, { line: 'The road' }, null);
    expect(await keepPicture(context, file, { line: 'The road' }, first)).toBe(first);
    expect([upload.mock.calls.length, saved.mock.calls.length]).toEqual([1, 1]);
  });

  it('saves only new words to the same picture', async () => {
    const first = await keepPicture(context, file, {}, null);
    const second = await keepPicture(context, file, { note: 'A druid' }, first);
    expect(second.picture.id).toBe(first.picture.id);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(saved.mock.lastCall?.[0]).toMatchObject({ previous: first.picture.handle, payload: { ...files, note: 'A druid' } });
  });

  it('stores another file as a picture of its own', async () => {
    const first = await keepPicture(context, file, {}, null);
    const second = await keepPicture(context, new Blob(['y']), {}, first);
    expect(second.picture.id).not.toBe(first.picture.id);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('takes the files back when the picture was not stored', async () => {
    saved.mockRejectedValue(new Error('refused'));
    await expect(keepPicture(context, file, {}, null)).rejects.toThrow('refused');
    expect(removed).toHaveBeenCalledWith(files);
  });
});

describe('the queue', () => {
  const holding = (count: number) => {
    fetched.mockResolvedValue([{}]);
    opened.mockResolvedValue({ ok: true, value: { kind: 'stage_queue', payload: { v: 1, items: Array.from({ length: count }, (_, n) => id(n + 100)) } }, handle: {} });
  };
  it('says whether the picture found room', async () => {
    holding(99);
    expect(await enqueuePicture(context, id(2))).toBe(true);
    holding(100);
    saved.mockClear();
    expect(await enqueuePicture(context, id(2))).toBe(false);
    expect(saved).not.toHaveBeenCalled();
    expect(await enqueuePicture(context, id(100))).toBe(true);
  });
});
