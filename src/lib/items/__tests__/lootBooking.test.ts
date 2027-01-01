import { beforeEach, describe, expect, it, vi } from 'vitest';

const shops = vi.hoisted(() => ({ empty: vi.fn(), papers: vi.fn() }));
vi.mock('../../shops', () => ({ plunderFromShop: shops.empty }));
vi.mock('../../shops/plunderPapers', () => ({ plunderPapers: shops.papers }));
const quests = vi.hoisted(() => ({ book: vi.fn() }));
vi.mock('../../quests/runs', () => ({ bookQuestParts: quests.book }));
const holdings = vi.hoisted(() => ({ take: vi.fn() }));
vi.mock('../../quests/questHoldings', () => ({ handOverItems: holdings.take }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { bookLoot } from '../lootBooking';
import { ItemsKeptError } from '../lootPrefill';

const keys = {} as CampaignKeys;
const identity = {} as Identity;
const papers = [{ id: 'paper', to: 'p:party' }];
const contractors = { parties: ['party'], characters: [] };
const moved = { given: ['paper'], gone: [], left: [], unsure: [] };

describe('booking a plundered shop', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    shops.papers.mockResolvedValue(moved);
  });

  it('empties the shop before any paper moves', async () => {
    const order: string[] = [];
    shops.empty.mockImplementation(async () => void order.push('goods'));
    shops.papers.mockImplementation(async () => (order.push('papers'), moved));
    expect(await bookLoot('camp', { kind: 'shop', shopId: 'shop', papers: ['paper'] }, papers, keys, identity, [])).toEqual({ papers: moved, items: [], late: false });
    expect(order).toEqual(['goods', 'papers']);
  });

  it('moves no paper when emptying fails', async () => {
    shops.empty.mockRejectedValue(new Error('outdated'));
    await expect(bookLoot('camp', { kind: 'shop', shopId: 'shop', papers: ['paper'] }, papers, keys, identity, [])).rejects.toThrow('outdated');
    expect(shops.papers).not.toHaveBeenCalled();
  });

  it('leaves the shop alone when there are only papers', async () => {
    await bookLoot('camp', { kind: 'shop', shopId: 'shop', papers: ['paper'], papersOnly: true }, papers, keys, identity, []);
    expect(shops.empty).not.toHaveBeenCalled();
    expect(shops.papers).toHaveBeenCalledOnce();
  });

  it('hands out nothing when every paper stays or a quest pays', async () => {
    expect(await bookLoot('camp', { kind: 'shop', shopId: 'shop', papers: ['paper'] }, [], keys, identity, [])).toEqual({ papers: null, items: [], late: false });
    quests.book.mockResolvedValue({ ended: false, contractors });
    expect(await bookLoot('camp', { kind: 'quest', questId: 'quest', parts: ['part'] }, [], keys, identity, [])).toEqual({ papers: null, items: [], late: false });
    expect(shops.papers).not.toHaveBeenCalled();
    expect(quests.book).toHaveBeenCalledOnce();
  });
});

describe('booking the end of a quest', () => {
  const handOver = [{ ref: 'srd:item:rope', need: 1, reason: 'Quest' }];
  const booking = { kind: 'quest' as const, questId: 'quest', parts: ['final'], status: 'completed' as const, handOver };
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('takes the items only once the quest has ended', async () => {
    const order: string[] = [];
    const taken = [{ ref: 'srd:item:rope', given: 1, missing: 0 }];
    quests.book.mockImplementation(async () => (order.push('quest'), { ended: true, contractors }));
    holdings.take.mockImplementation(async () => (order.push('items'), taken));
    expect(await bookLoot('camp', booking, [], keys, identity, [])).toEqual({ papers: null, items: taken, late: false });
    expect(order).toEqual(['quest', 'items']);
    expect(holdings.take).toHaveBeenCalledWith({ campaignId: 'camp', identity, isDm: true, records: [] }, handOver, contractors);
  });

  it('takes nothing a second time when somebody else ended the quest meanwhile', async () => {
    quests.book.mockResolvedValue({ ended: false, contractors });
    expect(await bookLoot('camp', booking, [], keys, identity, [])).toEqual({ papers: null, items: [], late: true });
    expect(holdings.take).not.toHaveBeenCalled();
  });

  it('leaves everything where it is when the quest could not end, and says when only the items stayed', async () => {
    quests.book.mockRejectedValueOnce(new Error('outdated'));
    await expect(bookLoot('camp', booking, [], keys, identity, [])).rejects.toThrow('outdated');
    expect(holdings.take).not.toHaveBeenCalled();
    quests.book.mockResolvedValue({ ended: true, contractors });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    holdings.take.mockRejectedValue(new Error('offline'));
    await expect(bookLoot('camp', booking, [], keys, identity, [])).rejects.toBeInstanceOf(ItemsKeptError);
  });
});
