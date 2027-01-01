/** What goods cost where the campaign has its own variant of an SRD item: customers see what the booking counts (`src/lib/shops/__tests__/booking.test.ts`) */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { loadSrdSources } from '../../../lib/rules/srd521/__tests__/fixtures';
import { buyPrice, sellPrice } from '../../../lib/shops/order';
import { emptyShop } from '../../../lib/shops/shop';
import { en } from '../../../i18n/en';

const ID = '01900000-0000-7000-8000-0000000000d1';
const ARROWS = 'srd:item:arrows';
const world = vi.hoisted(() => ({ entries: [] as object[], overrides: {} as Record<string, string>, rows: [] as object[], offline: false }));

vi.mock('../../../lib/characters/campaignContext', () => ({
  loadCampaignContext: async () => {
    if (world.offline) throw new TypeError('offline');
    return { library: { entries: world.entries, ruleset: { manifest: { overrides: world.overrides, excluded: [], characterOptions: {} } } }, revisions: new Map() };
  },
}));
vi.mock('../../../lib/campaignContent/client', async (original) => ({ ...(await original<object>()), fetchCampaignContent: async () => world.rows }));
vi.mock('../../../lib/campaign/parties', async (original) => ({ ...(await original<object>()), loadParties: async () => [], fetchMemberships: async () => [] }));
vi.mock('../../../lib/campaign/characterCards', () => ({ characterNames: async () => new Map() }));
vi.mock('../../../lib/campaign/currencyStore', () => ({ loadCurrencyBook: async () => null }));
vi.mock('../../../lib/items/conditionStore', () => ({ loadConditionSettings: async () => ({ settings: null }) }));

const { inStep, openContext, itemsMark } = await import('../useShopContext');
const sources = loadSrdSources();
const dataOf = (slug: string) => sources.find((source) => source.kind === 'item' && source.slug === slug)!.data as Record<string, unknown>;
const open = (whole = false) => openContext({ campaignId: 'campaign', keys: null, identity: {} as Identity, records: [], sources, lang: 'en', dictionary: en }, {} as CampaignKeys, whole);
const variant = (slug: string, changes: object, visibility = 'party') => {
  world.entries = [{ id: ID, kind: 'item', visibility, payload: { name: { en: 'Our own' }, description: {}, data: { ...dataOf(slug), ...changes } } }];
  world.overrides = { [`srd:item:${slug}`]: ID };
};

beforeEach(() => {
  world.entries = [];
  world.overrides = {};
  world.rows = [];
  world.offline = false;
});

describe('prices of variants', () => {
  it('take the place of the original when buying and selling, and a price of the shop goes first', async () => {
    const ref = 'srd:item:longsword';
    const shop = { ...emptyShop('Smithy'), factor: 100, buyback: 50, services: { buys: ['weapon' as const], repairs: [] } };
    const customer = { characterId: '', partyIds: [] };
    const prices = async (price?: number) => {
      const { infoOf, stages } = await open();
      const line = { id: ID, ref, quantity: 1, ...(price ? { price } : {}) };
      const stocked = { ...shop, stock: [line] };
      return [buyPrice(stocked, line, infoOf(ref), customer, stages), sellPrice(stocked, ref, undefined, infoOf(ref), customer, stages)];
    };
    expect(await prices()).toEqual([1500, 750]);
    variant('longsword', { cost: 2000 });
    expect(await prices()).toEqual([2000, 1000]);
    expect(await prices(3000)).toEqual([3000, 1500]);
  });

  it('only DM roles read leave the original in place', async () => {
    variant('longsword', { cost: 2000 }, 'gm');
    expect((await open()).infoOf('srd:item:longsword')?.cost).toBe(1500);
  });

  it('of ammunition count per piece: the bundle of the SRD is divided, a price set by hand stands', async () => {
    expect((await open()).infoOf(ARROWS)?.cost).toBe(5);
    variant('arrows', {});
    expect((await open()).infoOf(ARROWS)?.cost).toBe(5);
    variant('arrows', { cost: 20 });
    expect((await open()).infoOf(ARROWS)?.cost).toBe(20);
  });
});

describe('a shop that stays open', () => {
  it('sees from the rows alone that an item or the rules of the campaign changed', async () => {
    const row = (id: string, revision: number, visibility = 'party') => ({ id, visibility, envelope: { revision } });
    world.rows = [row('item', 1), row('ruleset', 4)];
    const before = await itemsMark('campaign');
    expect(await itemsMark('campaign')).toBe(before);
    for (const rows of [[row('item', 2), row('ruleset', 4)], [row('item', 1), row('ruleset', 5)], [row('item', 1, 'gm'), row('ruleset', 4)], [row('ruleset', 4)]]) {
      world.rows = rows;
      expect(await itemsMark('campaign')).not.toBe(before);
    }
  });

  it('opens without what can’t be loaded at first, and keeps what it has when it loads again', async () => {
    world.offline = true;
    expect((await open()).infoOf('srd:item:longsword')?.cost).toBe(1500);
    await expect(open(true)).rejects.toThrow('offline');
  });
});

describe('changes while the shop still loads', () => {
  /** A campaign whose loads end when the test says so */
  const slow = () => {
    let price = 1;
    let revision = 1;
    const ends: (() => void)[] = [];
    const shown: number[] = [];
    const errors: boolean[] = [];
    let isOffline = false;
    const open = vi.fn(() => {
      // What the server had when it was asked
      const read = price;
      const fails = isOffline;
      return new Promise<number>((resolve, reject) => ends.push(() => (fails ? reject(new TypeError('offline')) : resolve(read))));
    });
    const load = inStep({ open, mark: async () => String(revision), show: (opened) => void shown.push(opened), onError: (_err, isFirst) => void errors.push(isFirst) });
    const change = (next: number) => {
      price = next;
      revision++;
      load();
    };
    const end = async () => {
      await vi.waitFor(() => expect(ends.length).toBeGreaterThan(0));
      ends.shift()!();
      await new Promise((resolve) => setTimeout(resolve));
    };
    return { open, load, change, end, shown, errors, offline: (is: boolean) => void (isOffline = is) };
  };

  it('are shown afterwards, also the second of two', async () => {
    const shop = slow();
    shop.load();
    await shop.end();
    shop.change(2);
    await vi.waitFor(() => expect(shop.open).toHaveBeenCalledTimes(2));
    shop.change(3);
    await shop.end();
    await shop.end();
    expect(shop.shown).toEqual([1, 2, 3]);
  });

  it('are not missed during the very first load', async () => {
    const shop = slow();
    shop.load();
    shop.change(2);
    await shop.end();
    await shop.end();
    expect(shop.shown).toEqual([1, 2]);
  });

  it('bring one more load together, and none when nothing changed', async () => {
    const shop = slow();
    shop.load();
    for (const price of [2, 3, 4]) shop.change(price);
    await shop.end();
    await shop.end();
    expect(shop.shown).toEqual([1, 4]);
    shop.load();
    await new Promise((resolve) => setTimeout(resolve));
    expect(shop.open).toHaveBeenCalledTimes(2);
  });

  it('come with the next signal after a load that failed', async () => {
    const shop = slow();
    shop.load();
    await shop.end();
    shop.offline(true);
    shop.change(2);
    await shop.end();
    expect([shop.shown, shop.errors]).toEqual([[1], [false]]);
    shop.offline(false);
    shop.load();
    await shop.end();
    expect(shop.shown).toEqual([1, 2]);
  });
});
