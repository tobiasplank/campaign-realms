import { beforeEach, describe, expect, it, vi } from 'vitest';

const shops = vi.hoisted(() => ({ empty: vi.fn(), papers: vi.fn() }));
vi.mock('../../shops', () => ({ plunderFromShop: shops.empty }));
vi.mock('../../shops/plunderPapers', () => ({ plunderPapers: shops.papers }));
const quests = vi.hoisted(() => ({ book: vi.fn() }));
vi.mock('../../quests', () => ({ bookQuestParts: quests.book }));
const holdings = vi.hoisted(() => ({ take: vi.fn() }));
vi.mock('../../quests/questHoldings', () => ({ handOverItems: holdings.take }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { bookLoot } from '../lootBooking';
import { ItemsKeptError } from '../lootPrefill';

const keys = {} as CampaignKeys;
const identity = {} as Identity;
const papers = [{ id: 'paper', to: 'p:party' }];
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
    expect(await bookLoot('camp', { kind: 'shop', shopId: 'shop', papers: ['paper'] }, papers, keys, identity, [])).toEqual(moved);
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
    expect(await bookLoot('camp', { kind: 'shop', shopId: 'shop', papers: ['paper'] }, [], keys, identity, [])).toBeNull();
    expect(await bookLoot('camp', { kind: 'quest', questId: 'quest', parts: ['part'] }, [], keys, identity, [])).toBeNull();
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
    quests.book.mockImplementation(async () => void order.push('quest'));
    holdings.take.mockImplementation(async () => (order.push('items'), true));
    await bookLoot('camp', booking, [], keys, identity, []);
    expect(order).toEqual(['quest', 'items']);
    expect(holdings.take).toHaveBeenCalledWith({ campaignId: 'camp', identity, isDm: true, records: [] }, handOver);
  });

  it('leaves everything where it is when the quest could not end, and says when only the items stayed', async () => {
    quests.book.mockRejectedValueOnce(new Error('outdated'));
    await expect(bookLoot('camp', booking, [], keys, identity, [])).rejects.toThrow('outdated');
    expect(holdings.take).not.toHaveBeenCalled();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    holdings.take.mockRejectedValue(new Error('offline'));
    await expect(bookLoot('camp', booking, [], keys, identity, [])).rejects.toBeInstanceOf(ItemsKeptError);
  });
});
