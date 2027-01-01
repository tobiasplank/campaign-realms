/** A sheet shows a DM every side of a transfer before they stand for it */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { OpenedEntry } from '../../campaign/inventoryStore';

const { server } = vi.hoisted(() => ({ server: { rows: [] as { target: string; id: string; holder: string; distributionId: string | null }[], asked: [] as unknown[] } }));
vi.mock('../confirm', () => ({
  fetchConfirmations: async (_campaign: string, ids: string[]) => {
    const trades = server.rows.filter((row) => ids.includes(row.id)).map((row) => row.distributionId);
    return { rows: server.rows.filter((row) => ids.includes(row.id) || trades.includes(row.distributionId)) };
  },
}));
vi.mock('../../campaign/inventoryStore', () => ({
  fetchInventory: async (_campaign: string, characters: string[], parties: string[]) => {
    server.asked.push([characters, parties]);
    return { entries: server.rows.map(({ id, distributionId }) => ({ id, distributionId })) };
  },
  openInventory: async (_campaign: string, response: { entries: unknown[] }) => ({ unread: response.entries }),
  unconfirmedOf: (unread: unknown[]) => unread.map((entry) => ({ entry, change: {} })),
}));

import { withOtherSides } from '../otherSides';

const opened = (id: string, distributionId: string | null) => ({ entry: { id, distributionId }, change: {} }) as unknown as OpenedEntry;
const load = async (...entries: OpenedEntry[]) => (await withOtherSides('c', entries, {} as CampaignKeys)).map(({ entry }) => entry.id);

beforeEach(() => {
  server.asked = [];
  server.rows = [
    { target: 'entry', id: 'found', holder: 'anna', distributionId: null },
    { target: 'entry', id: 'given', holder: 'anna', distributionId: 'trade' },
    { target: 'entry', id: 'taken', holder: 'ben', distributionId: 'trade' },
    { target: 'entry', id: 'put', holder: 'anna', distributionId: 'chest' },
    { target: 'entry', id: 'kept', holder: 'party:watch', distributionId: 'chest' },
  ];
});

describe('the other sides of transfers', () => {
  it('follow the side of the sheet', async () => {
    expect(await load(opened('given', 'trade'), opened('found', null), opened('put', 'chest'))).toEqual(['given', 'taken', 'found', 'put', 'kept']);
    expect(server.asked).toEqual([[['ben'], ['watch']]]);
  });

  it('are not asked for when there are none', async () => {
    expect(await load(opened('found', null), opened('given', 'trade'), opened('taken', 'trade'))).toEqual(['found', 'given', 'taken']);
    expect(server.asked).toEqual([]);
  });
});
