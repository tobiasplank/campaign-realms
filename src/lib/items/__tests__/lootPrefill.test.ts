import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendingOf } from '../../campaign/distributionLoot';
import { lootByHand, sourceToBook, storeLootPrefill } from '../lootPrefill';
import { takeLootPrefill } from '../lootPrefillRead';

const C = 'campaign-1';

function stubStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('loot prefill', () => {
  it('keeps coin keys of any currency, old standard coin ids and per-person rewards', () => {
    stubStorage();
    storeLootPrefill(C, { v: 1, title: 'Rats', characters: ['a'], xp: 10, gear: [], coins: { 'elven:crown': 2, gp: 5 }, share: 'each' });
    expect(takeLootPrefill(C)).toMatchObject({ coins: { 'elven:crown': 2, gp: 5 }, share: 'each' });
    expect(takeLootPrefill(C)).toBeNull();
  });

  it('drops malformed coins and unknown shares', () => {
    stubStorage();
    sessionStorage.setItem(`realm-loot:${C}`, JSON.stringify({ v: 1, title: 'Rats', characters: [], xp: 0, gear: [], coins: { 'Bad Key': 2, 'a:b:c': 1, gp: 1 }, share: 'all' }));
    const loot = takeLootPrefill(C);
    expect(loot?.coins).toEqual({ gp: 1 });
    expect(loot?.share).toBeUndefined();
  });

  it('carries the booking of quest parts or a plundered shop, and drops malformed ones', () => {
    stubStorage();
    const quest = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
    storeLootPrefill(C, { v: 1, title: 'Reward', characters: [], xp: 0, gear: [], booking: { kind: 'quest', questId: quest, parts: ['advance', 'o1'], status: 'completed' } });
    expect(takeLootPrefill(C)?.booking).toEqual({ kind: 'quest', questId: quest, parts: ['advance', 'o1'], status: 'completed' });
    const rope = { ref: 'srd:item:rope', need: 2, reason: 'Quest' };
    sessionStorage.setItem(`realm-loot:${C}`, JSON.stringify({ v: 1, title: 'x', characters: [], xp: 0, gear: [], booking: { kind: 'quest', questId: quest, parts: ['final'], handOver: [rope, { ...rope, need: 0 }, { ...rope, ref: 'rope' }, { ...rope, extra: 1 }, null] } }));
    expect(takeLootPrefill(C)?.booking).toEqual({ kind: 'quest', questId: quest, parts: ['final'], handOver: [rope] });
    storeLootPrefill(C, { v: 1, title: 'Plunder', characters: [], xp: 0, gear: [], booking: { kind: 'shop', shopId: quest } });
    expect(takeLootPrefill(C)?.booking).toEqual({ kind: 'shop', shopId: quest });
    const ids = Array.from({ length: 21 }, (_none, index) => `01a240e4-26d7-79b3-b850-bfdd13a7b${String(100 + index)}`);
    storeLootPrefill(C, { v: 1, title: 'Plunder', characters: [], xp: 0, gear: [], booking: { kind: 'shop', shopId: quest, papers: ['x', ids[0], ...ids], papersOnly: true } });
    expect(takeLootPrefill(C)?.booking).toEqual({ kind: 'shop', shopId: quest, papers: ids.slice(0, 20), papersOnly: true });
    for (const booking of [{ kind: 'shop', shopId: 'x' }, { kind: 'quest', questId: quest, parts: [] }, { kind: 'other' }]) {
      sessionStorage.setItem(`realm-loot:${C}`, JSON.stringify({ v: 1, title: 'x', characters: [], xp: 0, gear: [], booking }));
      expect(takeLootPrefill(C)?.booking).toBeUndefined();
    }
    sessionStorage.setItem(`realm-loot:${C}`, JSON.stringify({ v: 1, title: 'x', characters: [], xp: 0, gear: [], booking: { kind: 'quest', questId: quest, parts: ['o1'], status: 'draft' } }));
    expect(takeLootPrefill(C)?.booking).toEqual({ kind: 'quest', questId: quest, parts: ['o1'] });
  });

  it('books the source only when something is handed out', () => {
    const shop = { kind: 'shop' as const, shopId: '01a240e4-26d7-79b3-b850-bfdd13a7bc1d' };
    const quest = { kind: 'quest' as const, questId: shop.shopId, parts: ['o1'] };
    for (const booking of [shop, quest]) {
      expect(sourceToBook({ booking }, 'give')).toEqual(booking);
      expect(sourceToBook({ booking }, 'take')).toBeNull();
    }
    expect(sourceToBook({}, 'give')).toBeNull();
    expect(sourceToBook(null, 'give')).toBeNull();
  });

  it('names the defeated NPCs with what was planned, and drops anything malformed', () => {
    stubStorage();
    const id = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
    const read = (npcs: unknown) => {
      sessionStorage.setItem(`realm-loot:${C}`, JSON.stringify({ v: 1, title: 'x', characters: [], xp: 0, gear: [], npcs }));
      return takeLootPrefill(C)?.npcs;
    };
    const planned = { items: [{ ref: 'srd:item:rope', quantity: 1 }], coins: { gp: 5 } };
    expect(read({ ids: [id, id, 'x'], planned })).toEqual({ ids: [id], planned });
    expect(read({ ids: [id], planned: { items: [], coins: {} } })).toEqual({ ids: [id], planned: { items: [], coins: {} } });
    for (const wrong of [{ ids: [id] }, { ids: [], planned }, { ids: [id], planned, more: 1 }, id]) expect(read(wrong)).toBeUndefined();
  });

  it('settles an old fight handed out by hand, with who took part', () => {
    stubStorage();
    const fight = { id: '01a240e4-26d7-79b3-b850-bfdd13a7bc1d', known: null };
    const report = { title: 'Rats', fighters: [{ kind: 'pc', characterId: 'a' }, { kind: 'pc', characterId: 'a' }, { kind: 'monster' }] };
    storeLootPrefill(C, lootByHand(fight, report));
    expect(takeLootPrefill(C)).toEqual({ v: 1, title: 'Rats', characters: ['a'], xp: 0, gear: [], fight, stillOffered: true });
    // Settled before: a cancelled distribution leaves nothing open
    expect(lootByHand({ ...fight, known: fight.id }, undefined)).toEqual({ v: 1, title: '', characters: [], xp: 0, gear: [], fight: { ...fight, known: fight.id } });
  });

  it('names the fight and the distribution known, and drops anything else', () => {
    stubStorage();
    const [fight, last] = ['01a240e4-26d7-79b3-b850-bfdd13a7bc1d', '01a240e4-26d7-79b3-b850-bfdd13a7bc1e'];
    const read = (value: unknown) => {
      sessionStorage.setItem(`realm-loot:${C}`, JSON.stringify({ v: 1, title: 'x', characters: [], xp: 0, gear: [], fight: value }));
      return takeLootPrefill(C)?.fight;
    };
    for (const known of [null, last]) expect(read({ id: fight, known })).toEqual({ id: fight, known });
    for (const wrong of [{ id: fight }, { id: 'x', known: null }, { id: fight, known: 'x' }, { id: fight, known: null, more: 1 }, fight]) expect(read(wrong)).toBeUndefined();
  });
});

describe('a distribution on its way', () => {
  it('keeps its id for the same plan only', () => {
    let count = 0;
    const next = () => `id-${++count}`;
    const first = sendingOf(null, 'a', next);
    expect(sendingOf(first, 'a', next)).toBe(first);
    expect(sendingOf(first, 'b', next)).toEqual({ id: 'id-2', plan: 'b' });
  });
});
