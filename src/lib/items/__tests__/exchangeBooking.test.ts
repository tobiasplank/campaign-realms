import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bookExchanges } from '../exchangeBooking';
import { InventoryError } from '../../campaign/inventoryStore';

const store = vi.hoisted(() => ({ fetch: vi.fn(), open: vi.fn(), record: vi.fn(), blocked: vi.fn() }));
vi.mock('../../campaign/inventoryStore', async (original) => ({ ...(await original<object>()), fetchInventory: store.fetch, openInventory: store.open, recordInventoryChanges: store.record, countingChanges: () => [] }));
vi.mock('../textBoard', () => ({ blockedBy: store.blocked, holderState: () => ({ skipped: new Set() }) }));

const CHEST = '00000000-0000-7000-8000-000000000003';
const draft = { id: '00000000-0000-7000-8000-000000000020', partyId: CHEST, coins: {}, items: [{ name: 'Rope', quantity: -1 }], reason: '' };
const book = () => bookExchanges('c', {} as never, {} as never, {} as never, [draft]);

describe('exchanging in a party storage', () => {
  beforeEach(() => {
    let number = 0;
    store.fetch.mockReset().mockImplementation(async () => ({ storageChanges: { [CHEST]: ++number } }));
    store.open.mockReset().mockResolvedValue({ entries: [] });
    store.record.mockReset().mockResolvedValue([]);
    store.blocked.mockReset().mockReturnValue(null);
  });
  const refuseOnce = () => store.record.mockRejectedValueOnce(new InventoryError(409, 'x', 'storage_changed'));

  it('writes again on top of what it read anew', async () => {
    refuseOnce();
    expect(await book()).toEqual([]);
    expect(store.record.mock.calls.map((call) => (call[3] as { storageChanges: unknown }).storageChanges)).toEqual([{ [CHEST]: 1 }, { [CHEST]: 2 }]);
  });

  it('says what is gone by then and writes nothing', async () => {
    refuseOnce();
    store.blocked.mockReturnValueOnce(null).mockReturnValue('gone');
    expect(await book()).toEqual([{ draft, why: 'gone' }]);
    expect(store.record).toHaveBeenCalledTimes(1);
  });
});
