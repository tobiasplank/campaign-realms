import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../keys';
import type { Identity } from '../../crypto/identity';
import type { OpenParty } from '../parties';

const saved = vi.fn();
const row = vi.fn();
const opened = vi.fn();
const upload = vi.fn();
const removed = vi.fn();
vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<typeof import('../../campaignContent/client')>()),
  saveCampaignContent: (_kinds: unknown, input: unknown) => saved(input),
  requestContentRow: () => row(),
  openCampaignContent: () => opened(),
}));
vi.mock('../../wiki/imageUpload', () => ({ uploadWikiImage: () => upload() }));
vi.mock('../../wiki/images', () => ({ deleteWikiImage: (path: string) => removed(path) }));

const { partyTry, savePartyTry, uploadPartyPicture } = await import('../partySaving');
const { ContentRequestError } = await import('../../campaignContent/client');

const keys = {} as CampaignKeys;
const identity = {} as Identity;
const picture = (path: string) => ({ path, key: 'k', width: 10, height: 10 });
const file = new File(['x'], 'x.png');
const words = { locale: 'en', name: 'The Watch', description: '', cast: 'pc' as const };
const old: OpenParty = { id: 'p1', lineageId: 'l1', name: { en: 'The Watch' }, description: {}, cast: 'pc', picture: picture('old'), handle: { id: 'p1', revision: 4 } as OpenParty['handle'] };
const lost = () => new TypeError('Failed to fetch');
/** What the server holds when the browser asks again */
const holds = (path: string) => {
  row.mockResolvedValue({});
  opened.mockResolvedValue({ ok: true, value: { kind: 'party', payload: { v: 1, lineageId: 'l1', name: {}, body: {}, picture: picture(path) } }, handle: { id: 'p1', revision: 5 } });
};
const attempt = async (state: ReturnType<typeof partyTry>, chosen: File | null = file, stored = old.picture ?? null) =>
  savePartyTry('c1', { ...words, picture: await uploadPartyPicture('c1', { file: chosen, stored, crop: null }, state) }, state, keys, identity);

beforeEach(() => {
  vi.resetAllMocks();
  let count = 0;
  upload.mockImplementation(async () => picture(`new${++count}`));
  saved.mockImplementation(async (input: { id?: string; previous?: { id: string } }) => ({ id: input.previous?.id ?? input.id, revision: 1 }));
});

describe('saving a party with its picture', () => {
  it('removes the picture before once the new one is stored', async () => {
    await attempt(partyTry(old));
    expect(removed.mock.calls).toEqual([['old']]);
  });

  it('removes the new file only when the server refused', async () => {
    saved.mockRejectedValue(new ContentRequestError(403, ''));
    await expect(attempt(partyTry(old))).rejects.toThrow();
    expect(removed.mock.calls).toEqual([['new1']]);
    removed.mockClear();
    for (const err of [lost(), new ContentRequestError(502, '')]) {
      saved.mockRejectedValue(err);
      await expect(attempt(partyTry(old))).rejects.toThrow();
    }
    expect(removed).not.toHaveBeenCalled();
  });

  it('goes on from what the server stored although the answer got lost', async () => {
    const state = partyTry(old);
    saved.mockRejectedValueOnce(lost());
    await expect(attempt(state)).rejects.toThrow();
    holds('new1');
    await attempt(state);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(saved.mock.lastCall?.[0]).toMatchObject({ previous: { revision: 5 }, payload: { picture: { path: 'new1' } } });
    expect(removed.mock.calls).toEqual([['old']]);
  });

  it('never makes a second party of a new one', async () => {
    const state = partyTry(null);
    saved.mockRejectedValueOnce(lost());
    await expect(attempt(state, file, null)).rejects.toThrow();
    row.mockResolvedValue(null);
    // The first request arrived after all
    saved.mockRejectedValueOnce(new ContentRequestError(409, '', true));
    await expect(attempt(state, file, null)).rejects.toThrow();
    expect(removed).not.toHaveBeenCalled();
    holds('new1');
    await attempt(state, file, null);
    expect(saved.mock.calls.slice(0, 2).map(([input]) => input.id)).toEqual([state.id, state.id]);
    expect(saved.mock.lastCall?.[0].previous).toMatchObject({ id: 'p1' });
  });

  it('keeps a file the stored party names, also when a later try is refused', async () => {
    const state = partyTry(old);
    saved.mockRejectedValueOnce(lost());
    await expect(attempt(state)).rejects.toThrow();
    holds('new1');
    saved.mockRejectedValueOnce(new ContentRequestError(409, ''));
    await expect(attempt(state)).rejects.toThrow();
    expect(removed).not.toHaveBeenCalled();
  });

  it('keeps the file when the first save arrives after the server was asked', async () => {
    const state = partyTry(old);
    saved.mockRejectedValueOnce(lost());
    await expect(attempt(state)).rejects.toThrow();
    // Asked too early: the old party is still there, then the first save lands and the second one conflicts
    holds('old');
    saved.mockRejectedValueOnce(new ContentRequestError(409, ''));
    await expect(attempt(state)).rejects.toThrow();
    expect(removed).not.toHaveBeenCalled();
    holds('new1');
    await attempt(state);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(removed.mock.calls).toEqual([['old']]);
  });

  it('removes a file chosen before when another one is stored in the end', async () => {
    const state = partyTry(old);
    saved.mockRejectedValueOnce(lost());
    await expect(attempt(state)).rejects.toThrow();
    holds('new1');
    await attempt(state, new File(['y'], 'y.png'));
    expect(removed.mock.calls.flat().sort()).toEqual(['new1', 'old']);
  });

  it('does not bring back a party that was dissolved in the meantime', async () => {
    const state = partyTry(old);
    saved.mockRejectedValueOnce(lost());
    await expect(attempt(state)).rejects.toThrow();
    row.mockResolvedValue(null);
    await expect(attempt(state)).rejects.toThrow('party gone');
    expect(saved).toHaveBeenCalledTimes(1);
  });
});
