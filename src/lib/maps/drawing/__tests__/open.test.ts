import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUT } from '../../../../pages/api/campaigns/[id]/content/[contentId]';
import { generateContentKey, sealContent } from '../../../crypto/campaignContent';
import { SYMMETRIC_WRAPPED_BYTES } from '../../../crypto/keyWrap';
import { generateSigningKeypair, serializeSigningPrivateKeys } from '../../../crypto/signing';
import { listsCampaign } from '../open';
import { idOf } from './examples';

const rpc = vi.hoisted(() => vi.fn());
const [CAMPAIGN, DRAWING, PUBLIC] = [idOf(1), idOf(2), 'abcdefghjk'];

vi.mock('../../../supabase', () => ({
  createSupabaseServerClient: () => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { public_id: 'abcdefghjk' }, error: null }) };
    return { auth: { getUser: async () => ({ data: { user: { id: '00000000-0000-4000-8000-0000000000aa' } } }) }, from: () => query, rpc };
  },
}));

async function save(kind: 'map_drawing' | 'note', revision = 1): Promise<number> {
  const envelope = await sealContent(generateContentKey(), { campaignId: CAMPAIGN, contentId: DRAWING, kind, visibility: 'gm', keyVersion: 1, revision }, { v: 1 }, serializeSigningPrivateKeys(generateSigningKeypair()));
  const grants = revision === 1 ? [{ recipientKind: 'campaign', recipientId: CAMPAIGN, campaignKeyVersion: 1, wrappedKey: Buffer.alloc(SYMMETRIC_WRAPPED_BYTES).toString('base64') }] : [];
  const request = new Request('https://realm.test/', { method: 'PUT', body: JSON.stringify({ kind, visibility: 'gm', envelope, grants }), headers: { 'Content-Type': 'application/json' } });
  return (await PUT({ request, params: { id: CAMPAIGN, contentId: DRAWING }, locals: { locale: 'en' } } as unknown as APIContext)).status;
}

describe('campaigns that may draw maps', () => {
  beforeEach(() => void rpc.mockReset().mockResolvedValue({ data: 1, error: null }));
  afterEach(() => vi.unstubAllEnvs());

  it('are only those the setting names in full', () => {
    expect(listsCampaign(` 0123456789, ${PUBLIC.toUpperCase()}\n`, PUBLIC)).toBe(true);
    for (const setting of [undefined, '', '*', 'all', PUBLIC.slice(1), `${PUBLIC}0`]) expect(listsCampaign(setting, PUBLIC)).toBe(false);
    expect(listsCampaign('', '')).toBe(false);
  });

  it('are the only ones that start a drawing', async () => {
    for (const setting of ['', '0123456789']) {
      vi.stubEnv('MAP_DRAWING_CAMPAIGNS', setting);
      expect(await save('map_drawing')).toBe(403);
    }
    expect(rpc).not.toHaveBeenCalled();
    vi.stubEnv('MAP_DRAWING_CAMPAIGNS', PUBLIC);
    expect(await save('map_drawing')).toBe(200);
  });

  it('are asked neither for other content nor for the new key of a stored drawing', async () => {
    vi.stubEnv('MAP_DRAWING_CAMPAIGNS', '');
    expect(await save('note')).toBe(200);
    expect(await save('map_drawing', 2)).toBe(200);
  });
});
