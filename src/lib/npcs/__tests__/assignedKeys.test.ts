/** Without the keys of the assigned member nothing of an NPC is sealed anew or handed over, and nothing is written before that is known */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import type { CharacterSheetSection } from '../../rules/srd521/parse';
import { assignNpc, saveNpcSheet, setNpcRevealed } from '../saving';
import type { NpcListResponse, NpcRecord } from '../wire';

vi.mock('../../campaign/inventoryStore', () => ({ shareNpcEntries: async () => undefined }));

const NPC = '0193a1b2-0000-7000-8000-0000000000a1';
const record = { id: NPC, campaignId: NPC, ownerId: 'dm', keyVersion: 1, settings: { controllerId: 'tam', canPlay: true, combat: 'none', revealed: true }, sections: {} } as unknown as NpcRecord;
const list = { records: [record], signers: {}, dmIds: ['dm'], memberKeys: { tam: null } } as unknown as NpcListResponse;
const keys = { keys: {}, state: { versions: {} } } as unknown as CampaignKeys;
const identity = { userId: 'dm' } as unknown as Identity;
const sent = vi.fn(async () => Response.json({ success: true }));

beforeEach(() => {
  sent.mockClear();
  vi.stubGlobal('fetch', sent);
});
afterEach(() => vi.unstubAllGlobals());

it.each<[string, () => Promise<unknown>]>([
  ['hiding it', () => setNpcRevealed(record, false, list, keys, identity)],
  ['assigning it', () => assignNpc(record, 'tam', true, list, keys, identity)],
  ['its first sheet', () => saveNpcSheet(record, {} as CharacterSheetSection, null, null, list, keys, identity)],
])('refuses %s before the first write', async (_name, work) => {
  await expect(work()).rejects.toThrow('member keys missing');
  expect(sent).not.toHaveBeenCalled();
});
