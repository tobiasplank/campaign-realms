import { describe, expect, it } from 'vitest';
import { fightParam, fighterOf, parseFightParam, parseWorldSecret } from '../secret';
import { plunderShop } from '../../shops/order';
import { emptyShop, emptyShopSecret, type ShopPayload } from '../../shops/shop';

const NODE = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const NPC = '01a240e4-26d7-79b3-b850-bfdd13a7bc1e';
const SHOP = '01a240e4-26d7-79b3-b850-bfdd13a7bc1f';

describe('person links (questions 7 and 17)', () => {
  it('parses the DM-only links of a person', () => {
    expect(parseWorldSecret({ v: 1, worldId: NODE, npcId: NPC, statBlock: { source: 'srd', ref: 'bandit-captain' } })?.statBlock).toEqual({ source: 'srd', ref: 'bandit-captain' });
    expect(parseWorldSecret({ v: 1, worldId: NODE, npcId: null, statBlock: null })).not.toBeNull();
    expect(parseWorldSecret({ v: 1, worldId: NODE, npcId: null, statBlock: { source: 'npc', ref: NPC } })).toBeNull();
    expect(parseWorldSecret({ v: 1, worldId: NODE, npcId: 'x', statBlock: null })).toBeNull();
    expect(parseWorldSecret({ v: 1, worldId: NODE, npcId: null, statBlock: null, name: 'Mara' })).toBeNull();
  });

  it('fights with the stat block first, else the NPC sheet', () => {
    expect(fighterOf({ npcId: NPC, statBlock: { source: 'creature', ref: NODE } })).toEqual({ source: 'creature', ref: NODE });
    expect(fighterOf({ npcId: NPC, statBlock: null })).toEqual({ source: 'npc', ref: NPC });
    expect(fighterOf({ npcId: null, statBlock: null })).toBeNull();
    expect(fighterOf(undefined)).toBeNull();
  });

  it('round-trips the fight parameter and rejects others', () => {
    expect(parseFightParam(fightParam({ source: 'npc', ref: NPC }))).toEqual({ source: 'npc', ref: NPC });
    expect(parseFightParam('srd:bandit')).toEqual({ source: 'srd', ref: 'bandit' });
    expect(parseFightParam('pc:' + NPC)).toBeNull();
    expect(parseFightParam('srd:../x')).toBeNull();
    expect(parseFightParam(null)).toBeNull();
  });
});

describe('plundering a shop', () => {
  const shop = (stock: ShopPayload['stock']): ShopPayload => ({ ...emptyShop('Anvil'), stock });

  it('hands out counted stock and cash and empties both', () => {
    const result = plunderShop(
      shop([
        { id: 'a', ref: 'srd:longsword', quantity: 2, condition: 'worn' },
        { id: 'b', ref: 'srd:rope', quantity: null },
        { id: 'c', ref: 'srd:torch', quantity: 0 },
      ]),
      { ...emptyShopSecret(SHOP), cash: 12_345 },
    );
    expect(result.items).toEqual([{ ref: 'srd:longsword', quantity: 2, condition: 'worn' }]);
    expect(result.coins).toEqual({ gp: 123, sp: 4, cp: 5 });
    expect(result.shop.stock.map((line) => line.quantity)).toEqual([0, null, 0]);
    expect(result.secret.cash).toBe(0);
  });

  it('keeps unlimited cash', () => {
    const result = plunderShop(shop([]), { ...emptyShopSecret(SHOP), cash: null });
    expect(result.coins).toEqual({});
    expect(result.secret.cash).toBeNull();
  });
});
