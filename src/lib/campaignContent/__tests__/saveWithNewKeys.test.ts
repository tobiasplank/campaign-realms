/** A form that was open while the campaign's keys were replaced still saves: the server's refusal fetches the new ones */
import { afterEach, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { generateSigningKeypair, serializeSigningPrivateKeys } from '../../crypto/signing';
import { ContentRequestError, refuseUnconfirmed, saveCampaignContent, UnconfirmedError } from '../client';
import { LIBRARY_CONTENT } from '../kinds';

const CAMPAIGN = '0193a1b2-0000-7000-8000-0000000000c1';
const page = vi.hoisted(() => ({ keys: null as unknown }));
vi.mock('../../campaign/keys', async (original) => {
  const actual = await original<typeof import('../../campaign/keys')>();
  return { ...actual, changedKeys: (before: CampaignKeys) => Promise.resolve(actual.sameKeys(before, page.keys as CampaignKeys) ? null : page.keys) };
});

const keysOf = (version: number) =>
  ({ campaignId: CAMPAIGN, keys: { campaign: { key: new Uint8Array(32).fill(version), version } }, waiting: [], broken: [], state: { versions: { campaign: version, dm: 1 } } }) as unknown as CampaignKeys;
const identity = { userId: CAMPAIGN, signingKeys: serializeSigningPrivateKeys(generateSigningKeypair()) } as unknown as Identity;
const input = { campaignId: CAMPAIGN, kind: 'note', visibility: 'party', payload: { v: 1, lineageId: '0193a1b2-0000-7000-8000-0000000000e1', name: { de: 'Gasthaus' }, body: { de: 'Am Fluss.' } } } as const;

/** A server that takes content only for version `current` of the key; what it was sent */
function serve(current: number) {
  const sent: number[] = [];
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
    const { grants } = JSON.parse(String(init?.body)) as { grants: { campaignKeyVersion: number }[] };
    sent.push(grants[0].campaignKeyVersion);
    return grants[0].campaignKeyVersion === current ? Response.json({ success: true }) : Response.json({ success: false, error: 'replaced' }, { status: 409 });
  });
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

it('seals for the new key and sends again', async () => {
  page.keys = keysOf(2);
  const sent = serve(2);
  expect((await saveCampaignContent(LIBRARY_CONTENT, input, keysOf(1), identity)).revision).toBe(1);
  expect(sent).toEqual([1, 2]);
});

it('tries only once, and not at all when the keys are the same', async () => {
  page.keys = keysOf(2);
  const sent = serve(3);
  await expect(saveCampaignContent(LIBRARY_CONTENT, input, keysOf(1), identity)).rejects.toBeInstanceOf(ContentRequestError);
  await expect(saveCampaignContent(LIBRARY_CONTENT, input, keysOf(2), identity)).rejects.toMatchObject({ status: 409, message: 'replaced' });
  expect(sent).toEqual([1, 2, 2]);
});

it('gives a row taken from the players a new key when it comes back', async () => {
  serve(1);
  const first = await saveCampaignContent(LIBRARY_CONTENT, input, keysOf(1), identity);
  expect((await saveCampaignContent(LIBRARY_CONTENT, { ...input, previous: { ...first, withheld: true } }, keysOf(1), identity)).keyVersion).toBe(2);
});

it('never lets the assistant sign what no DM has confirmed', async () => {
  const sent = serve(1);
  const first = await saveCampaignContent(LIBRARY_CONTENT, input, keysOf(1), identity);
  const previous = { ...first, former: { state: 'unconfirmed' as const, by: '' } };
  refuseUnconfirmed();
  try {
    await expect(saveCampaignContent(LIBRARY_CONTENT, { ...input, previous }, keysOf(1), identity)).rejects.toBeInstanceOf(UnconfirmedError);
  } finally {
    refuseUnconfirmed(false);
  }
  expect(sent).toHaveLength(1);
});
