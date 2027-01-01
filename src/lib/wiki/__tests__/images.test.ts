/** Pictures of an article around a save: one that comes back is kept before anything names it (images.ts) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { steps } = vi.hoisted(() => ({ steps: [] as string[] }));
vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<typeof import('../../campaignContent/client')>()),
  saveCampaignContent: async (_kinds: unknown, input: { kind: string; id?: string; previous?: { id: string } }) => {
    steps.push(`save ${input.kind}`);
    return { id: input.previous?.id ?? input.id };
  },
}));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { WikiPayload } from '../entry';
import type { WikiImage } from '../imagePayload';
import { saveWikiEntry, type OpenWikiItem } from '../store';

const ID = '01900000-0000-7000-8000-000000000001';
const picture = (name: string): WikiImage => ({ path: `campaigns/c/${name}`, key: 'A'.repeat(43) + '=', width: 4, height: 3 });
const payload = (...names: string[]): WikiPayload => ({
  v: 1,
  lineageId: ID,
  title: 'The mill',
  type: 'place',
  tags: [],
  summary: '',
  links: {},
  doc: { type: 'doc', content: [{ type: 'paragraph' }] },
  gallery: names.map((name) => ({ kind: 'image', image: picture(name) })),
} as unknown as WikiPayload);
const before = (...names: string[]) => ({ id: ID, visibility: 'gm', stored: payload(...names), fragments: [], record: { rekeyRequired: false, visibility: 'gm', grants: [] }, handle: { id: ID } }) as unknown as OpenWikiItem;
const save = (next: WikiPayload, previous: OpenWikiItem) =>
  saveWikiEntry({ campaignId: 'c', id: ID, payload: next, visibility: 'gm', previous, reserved: new Set() }, { characters: [], memberships: [] } as never, {} as CampaignKeys, {} as Identity);

describe('pictures around a save', () => {
  let status = 200;
  beforeEach(() => {
    steps.length = 0;
    status = 200;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      steps.push(`${init?.method} ${url.split('/').pop()}`);
      return Response.json({ success: status === 200 }, { status });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps a picture that came back first, and drops an unused one last', async () => {
    await save(payload('stays', 'back'), before('stays', 'gone'));
    expect(steps).toEqual(['POST back', 'save wiki', 'DELETE gone']);
  });

  it('stores nothing while it is not sure that the picture stays', async () => {
    status = 500;
    await expect(save(payload('back'), before('gone'))).rejects.toThrow();
    expect(steps).toEqual(['POST back']);
  });
});
