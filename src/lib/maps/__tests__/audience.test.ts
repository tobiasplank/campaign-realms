/** Who sees a map (plan 09, building plan 7); the server and the recipients are replaced here */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { MapPayload } from '../map';
import type { OpenMap } from '../marksStore';

const server = vi.hoisted(() => ({
  outline: [] as { id: string; kind: string; visibility: string; rekeyRequired: boolean }[],
  maps: [] as unknown[],
  saved: [] as { visibility: string; payload: { audience?: string }; recipients?: { userId: string }[]; rekey?: boolean }[],
  withKeys: ['u1'],
}));
vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<object>()),
  fetchContentOutline: () => Promise.resolve(server.outline),
  saveCampaignContent: (_: unknown, input: (typeof server.saved)[number]) => Promise.resolve(void server.saved.push(input)),
}));
vi.mock('../marksStore', async (original) => ({ ...(await original<object>()), loadMaps: () => Promise.resolve({ maps: server.maps, locked: [] }) }));
vi.mock('../../wiki/store', async (original) => ({
  ...(await original<object>()),
  fetchWikiRecipients: () =>
    Promise.resolve({ characters: [{ characterId: '00000000-0000-4000-8000-0000000000e1', ownerId: 'u1' }], memberships: [], publicKeys: server.withKeys.map((userId) => ({ userId, publicKeys: { x25519PublicKey: '', mlkemPublicKey: '' } })) }),
}));

const { audienceOf, reconcileMapAudiences, saveMapAudience } = await import('../audience');

/** The one character of the campaign */
const ONLY_BRAM = 'c:00000000-0000-4000-8000-0000000000e1';

const payload: MapPayload = { v: 1, title: 'a', folder: '', placeId: null, picture: { width: 9, height: 9, key: '', files: [] }, grid: null, cell: null, north: 0, links: [] };
function open(visibility: string, audience?: string, users: string[] = []): OpenMap {
  const grants = users.map((recipientId) => ({ recipientKind: 'user', recipientId }));
  const map = { payload: { ...payload, ...(audience ? { audience } : {}) }, handle: { id: 'm', visibility }, rekeyRequired: false, savedAt: '', record: { id: 'm', visibility, rekeyRequired: false, grants } };
  return { id: 'm', map, secret: null } as unknown as OpenMap;
}
const keys = {} as CampaignKeys;
const identity = {} as Identity;
beforeEach(() => Object.assign(server, { outline: [{ id: 'm', kind: 'map', visibility: 'gm', rekeyRequired: false }], maps: [], saved: [], withKeys: ['u1'] }));

describe('saveMapAudience', () => {
  it('stores parties and characters with the keys of their players', async () => {
    await saveMapAudience('c', open('party'), { shownTo: 'selected', audience: ONLY_BRAM }, keys, identity);
    expect(server.saved).toMatchObject([{ visibility: 'selected', payload: { audience: ONLY_BRAM }, recipients: [{ userId: 'u1' }] }]);
  });
  it('keeps the choice for DM roles only while nobody can open it', async () => {
    server.withKeys = [];
    await saveMapAudience('c', open('party'), { shownTo: 'selected', audience: ONLY_BRAM }, keys, identity);
    expect(server.saved).toMatchObject([{ visibility: 'gm', payload: { audience: ONLY_BRAM } }]);
    expect(audienceOf(open('gm', ONLY_BRAM))).toEqual({ shownTo: 'selected', audience: ONLY_BRAM });
  });
  it('drops the old choice when everyone or nobody sees it', async () => {
    await saveMapAudience('c', open('selected', ONLY_BRAM, ['u1']), { shownTo: 'party' }, keys, identity);
    await saveMapAudience('c', open('selected', ONLY_BRAM, ['u1']), { shownTo: 'gm' }, keys, identity);
    await saveMapAudience('c', open('selected', ONLY_BRAM, ['u1']), { shownTo: 'selected', audience: 'gm' }, keys, identity);
    expect(server.saved.map(({ visibility }) => visibility)).toEqual(['party', 'gm', 'gm']);
    expect(server.saved.every((saved) => !('audience' in saved.payload))).toBe(true);
  });
});

describe('reconcileMapAudiences', () => {
  it('gives the map to a player who set up the keys later, and leaves the others alone', async () => {
    server.maps = [open('gm', ONLY_BRAM), open('gm'), open('selected', ONLY_BRAM, ['u1'])];
    await reconcileMapAudiences('c', keys, identity);
    expect(server.saved).toMatchObject([{ visibility: 'selected', recipients: [{ userId: 'u1' }] }]);
  });
  it('takes it from a player who left', async () => {
    server.maps = [open('selected', ONLY_BRAM, ['u1', 'u2'])];
    await reconcileMapAudiences('c', keys, identity);
    expect(server.saved).toMatchObject([{ visibility: 'selected', recipients: [{ userId: 'u1' }], rekey: true }]);
  });
  it('asks for nothing when every map is for everyone', async () => {
    server.outline = [{ id: 'm', kind: 'map', visibility: 'party', rekeyRequired: false }];
    server.maps = [open('gm', ONLY_BRAM)];
    await reconcileMapAudiences('c', keys, identity);
    expect(server.saved).toEqual([]);
  });
});
