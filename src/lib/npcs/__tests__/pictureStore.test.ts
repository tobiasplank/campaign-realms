import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import { CharacterApiError } from '../../characters/client';
import type { Identity } from '../../crypto/identity';
import type { CharacterCardSection } from '../../rules/srd521/parse';
import type { NpcRecord } from '../wire';

const files = vi.hoisted(() => ({ deleted: [] as string[], uploadedFor: '' as string | undefined, stored: null as unknown, refuse: 0 }));
vi.mock('../../characters/client', async (original) => ({
  ...(await original<typeof import('../../characters/client')>()),
  uploadPortrait: async (_webp: Blob, campaignId?: string) => {
    files.uploadedFor = campaignId;
    return { path: 'new', key: 'k' };
  },
  deletePortrait: async (path: string) => void files.deleted.push(path),
}));
vi.mock('../client', () => ({
  fetchNpcs: async () => ({ records: [] }),
  openNpcSection: async () => null,
}));
vi.mock('../saving', () => ({
  saveNpcSection: async (_c: string, _n: string, _s: string, value: unknown, handle: object) => {
    if (files.refuse) throw new CharacterApiError(files.refuse, 'refused');
    files.stored = value;
    return handle;
  },
}));

const { removeNpcPicture, saveNpcPicture, withCrops } = await import('../pictureStore');

const record = { id: 'npc', campaignId: 'campaign' } as NpcRecord;
const [keys, identity] = [{} as CampaignKeys, {} as Identity];
const card = (portrait: CharacterCardSection['portrait']) => ({
  value: { version: 1, name: 'Garrick', portrait, classLabel: '', speciesLabel: '', level: 1 } satisfies CharacterCardSection,
  handle: { key: new Uint8Array(32), keyVersion: 1, revision: 1 },
});

beforeEach(() => Object.assign(files, { deleted: [], uploadedFor: undefined, stored: null, refuse: 0 }));

describe('saveNpcPicture', () => {
  it('uploads for the campaign and deletes the old file once the card is stored', async () => {
    const saved = await saveNpcPicture(record, card({ path: 'old', key: 'k' }), new Blob(), keys, identity);
    expect(files).toMatchObject({ uploadedFor: 'campaign', deleted: ['old'] });
    expect(saved.value.portrait).toEqual({ path: 'new', key: 'k' });
  });

  it('leaves a picture other places show', async () => {
    await saveNpcPicture(record, card({ path: 'old', key: 'k', shared: true }), new Blob(), keys, identity);
    expect(files.deleted).toEqual([]);
  });

  it('deletes the new file when the card is refused, and keeps both without an answer', async () => {
    files.refuse = 403;
    await expect(saveNpcPicture(record, card({ path: 'old', key: 'k' }), new Blob(), keys, identity)).rejects.toMatchObject({ status: 403 });
    expect(files.deleted).toEqual(['new']);
    files.refuse = 500;
    await expect(saveNpcPicture(record, card({ path: 'old', key: 'k' }), new Blob(), keys, identity)).rejects.toMatchObject({ status: 500 });
    expect(files.deleted).toEqual(['new']);
  });
});

it('removeNpcPicture leaves the card without one', async () => {
  expect((await removeNpcPicture(record, card({ path: 'old', key: 'k' }), keys, identity)).value.portrait).toBeNull();
  expect(files.deleted).toEqual(['old']);
});

it('withCrops keeps the picture and refuses another one', () => {
  const crop = { x: 0, y: 0, width: 0.5, height: 0.5 };
  const { value } = card({ path: 'old', key: 'k', shared: true, cropTall: crop });
  expect(withCrops(value, 'old', { crop }).portrait).toEqual({ path: 'old', key: 'k', shared: true, crop });
  expect(() => withCrops(value, 'other', { crop })).toThrow('');
});
