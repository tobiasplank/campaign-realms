import { expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';

const list = vi.fn();
vi.mock('../../characters/client', () => ({ request: () => list(), parseSectionValue: (_section: string, value: unknown) => value, recordRevision: () => 'ok' }));
vi.mock('../../crypto/keyWrap', () => ({ unwrapKeyForController: async () => 'key', unwrapKeyForDm: async () => 'key', unwrapKeyWithCampaignKey: async () => 'key' }));
vi.mock('../../crypto/characterSections', async (original) => ({ ...(await original<typeof import('../../crypto/characterSections')>()), openSection: async (_key: unknown, { characterId }: { characterId: string }) => ({ value: { name: characterId } }) }));

const { npcNames, npcNamesForAll } = await import('../client');
const npc = (id: string, revealed: boolean, recipientKind: string, campaignKeyVersion: number | null = 2, controllerId: string | null = null) => ({
  id,
  settings: { revealed, controllerId, canPlay: false, combat: 'none' },
  sections: { card: { envelope: { keyVersion: 1, revision: 1 }, signedBy: 'dm', grants: [{ recipientKind: 'campaign_gm', campaignKeyVersion: 1, wrappedKey: 'x' }, { recipientKind, campaignKeyVersion, wrappedKey: 'x' }] } },
});

it('names only NPCs every member can read', async () => {
  list.mockResolvedValue({
    records: [npc('known', true, 'campaign'), npc('hidden', false, 'campaign'), npc('not ready', true, 'campaign_gm'), npc('old key', true, 'campaign', 1), npc('lent', false, 'controller', null, 'player')],
    signers: { dm: {} },
    dmIds: ['dm'],
  });
  const keys = { keys: { campaign: { version: 2, key: 'c' } }, dmKeypair: { privateKeys: 'd' }, state: { versions: { dm: 1 } } } as unknown as CampaignKeys;
  const reader = { userId: 'dm' } as Identity;
  expect((await npcNames('campaign', keys, reader)).size).toBe(5);
  expect([...(await npcNamesForAll('campaign', keys, reader)).values()]).toEqual(['known']);
});
