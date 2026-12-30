/** Nobody gets the sheet of an NPC whose notes for DM roles still stand in it */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { settleNpc, sent } = vi.hoisted(() => ({ settleNpc: vi.fn(), sent: [] as unknown[] }));
vi.mock('../secretStore', () => ({ settleNpc }));
vi.mock('../../campaign/inventoryStore', () => ({ shareNpcEntries: async () => undefined }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { assignNpc, NpcNotesKept } from '../client';
import type { NpcListResponse, NpcRecord } from '../wire';

const record = { id: 'n', campaignId: 'c', ownerId: 'o', sections: {}, settings: { controllerId: 'p', canPlay: false } } as unknown as NpcRecord;
const list = { memberKeys: { p: {} } } as unknown as NpcListResponse;
const assign = (userId: string | null, canPlay: boolean) => assignNpc(record, userId, canPlay, list, {} as CampaignKeys, {} as Identity);

beforeEach(() => {
  sent.length = 0;
  settleNpc.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    expect(settleNpc).toHaveBeenCalledTimes(JSON.parse(String(init.body)).canPlay ? 1 : 0);
    sent.push(JSON.parse(String(init.body)));
    return new Response('{"success":true}', { headers: { 'Content-Type': 'application/json' } });
  });
});

describe('assigning an NPC', () => {
  it('moves the notes before the member may play it', async () => {
    settleNpc.mockResolvedValue(undefined);
    await assign('p', true);
    expect(sent).toEqual([{ action: 'controller', userId: 'p', canPlay: true }]);
  });

  it('changes nothing when they can not be moved', async () => {
    settleNpc.mockRejectedValue(new Error('offline'));
    await expect(assign('p', true)).rejects.toBeInstanceOf(NpcNotesKept);
    expect(sent).toEqual([]);
  });

  it('does not wait for them without play permission, nor to take it back', async () => {
    settleNpc.mockRejectedValue(new Error('offline'));
    await assign('p', false);
    await assign(null, false);
    expect(sent).toHaveLength(2);
  });
});
