import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { CIPHERTEXT_TIERS } from '../../crypto/padding';
import { HYBRID_SIGNATURE_BYTES } from '../../crypto/signing';
import { dropAllShared, setCampaignLive } from '../../api/shared';
import { fetchCampaignContent, fetchContentOutline } from '../client';
import { loadCampaignLibrary } from '../library';

const CAMPAIGN = '00000000-0000-7000-8000-000000000001';
/** Zero bytes of the length the envelope parser expects */
const bytes = (length: number) => Buffer.alloc(length).toString('base64');
const ENVELOPE = { v: 1, keyVersion: 1, revision: 1, iv: bytes(12), ct: bytes(CIPHERTEXT_TIERS[0]), sig: bytes(HYBRID_SIGNATURE_BYTES) };
const row = (id: string, kind: string, updatedAt: string) => ({
  id, campaignId: CAMPAIGN, kind, visibility: 'party', envelope: ENVELOPE, author: null, creatorId: null, rekeyRequired: false, createdAt: updatedAt, updatedAt, grants: [],
});
const ROWS = [row('a', 'wiki', '2026-01-03'), row('b', 'quest', '2026-01-02'), row('c', 'wiki', '2026-01-01'), row('d', 'wiki_comment', '2026-01-04')];

describe('campaign content on one page', () => {
  let asked: string[] = [];
  beforeEach(() => {
    asked = [];
    setCampaignLive(CAMPAIGN, true);
    vi.stubGlobal('fetch', async (url: string) => {
      const kinds = new URL(url, 'http://localhost').searchParams.get('kind')?.split(',');
      asked.push(kinds?.join(',') ?? 'everything');
      if (url.includes('outline=1')) return Response.json({ success: true, outline: ROWS.filter((entry) => !kinds || kinds.includes(entry.kind)).map(({ id, kind, visibility, rekeyRequired }) => ({ id, kind, visibility, rekeyRequired })) });
      return Response.json({ success: true, content: ROWS.filter((entry) => !kinds || kinds.includes(entry.kind)) });
    });
  });
  afterEach(() => {
    dropAllShared();
    setCampaignLive(CAMPAIGN, false);
    vi.unstubAllGlobals();
  });

  it('requests a kind once and only the kinds still missing', async () => {
    const [first] = await Promise.all([fetchCampaignContent(CAMPAIGN, ['wiki']), fetchCampaignContent(CAMPAIGN, ['wiki', 'wiki_comment'])]);
    expect(first.map((entry) => entry.id)).toEqual(['a', 'c']);
    expect(asked).toEqual(['wiki', 'wiki_comment']);
    expect((await fetchCampaignContent(CAMPAIGN, ['wiki_comment', 'wiki', 'quest'])).map((entry) => entry.id)).toEqual(['d', 'a', 'b', 'c']);
    expect(asked).toEqual(['wiki', 'wiki_comment', 'quest']);
  });

  it('gives every caller its own list', async () => {
    (await fetchCampaignContent(CAMPAIGN, ['wiki'])).pop();
    expect(await fetchCampaignContent(CAMPAIGN, ['wiki'])).toHaveLength(2);
  });

  it('asks only for the kind somebody counts, apart from the whole outline', async () => {
    const [quests] = await Promise.all([fetchContentOutline(CAMPAIGN, 'quest'), fetchContentOutline(CAMPAIGN, 'quest')]);
    expect(quests.map((entry) => entry.id)).toEqual(['b']);
    expect(asked).toEqual(['quest']);
    expect(await fetchContentOutline(CAMPAIGN)).toHaveLength(ROWS.length);
    expect(asked).toEqual(['quest', 'everything']);
  });

  it('never loads articles, quests or other modules for the library', async () => {
    const keys = { campaignId: CAMPAIGN, keys: {}, dmKeypair: null } as unknown as CampaignKeys;
    const library = await loadCampaignLibrary(CAMPAIGN, keys, { userId: 'me' } as unknown as Identity);
    expect(library.entries).toEqual([]);
    expect(asked).toHaveLength(1);
    expect(asked[0].split(',').sort()).toEqual(['background', 'class', 'commoner', 'creature', 'feat', 'item', 'language', 'note', 'ruleset', 'species', 'spell', 'subclass']);
  });
});
