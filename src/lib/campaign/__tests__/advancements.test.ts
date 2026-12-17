import { describe, expect, it } from 'vitest';
import {
  addLedgerEntry,
  addXpGift,
  advancementWaiting,
  emptyLedger,
  entryForRequest,
  openRequests,
  parseAdvancementLedger,
  parseAdvancementRequest,
  rejectRequest,
  standingOf,
  xpTotalEntry,
  type LedgerEntry,
  type OpenRequest,
} from '../advancements';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const dm = id(1);
const player = id(2);
const hero = id(10);
const rogue = id(11);
const at = '2026-12-06T20:00:00.000Z';

const entry = (patch: Partial<LedgerEntry>): LedgerEntry => ({ id: id(100), at, by: dm, kind: 'xp', characters: [hero], amount: 300, reason: '', ...patch });
const request = (n: number, patch: Partial<OpenRequest['request']> = {}, sender = player): OpenRequest => ({
  id: id(200 + n),
  senderId: sender,
  createdAt: at,
  request: { v: 1, kind: 'xp', characterId: hero, amount: 100, reason: 'Goblins', ...patch },
});

describe('advancement ledger', () => {
  it('adds XP for every named character and keeps the total at 0 or more', () => {
    let ledger = addLedgerEntry(emptyLedger(), entry({ characters: [hero, rogue, hero], amount: 450 }));
    expect(ledger.characters[hero]).toEqual({ xp: 450, level: null });
    expect(ledger.characters[rogue]).toEqual({ xp: 450, level: null });
    ledger = addLedgerEntry(ledger, entry({ id: id(101), characters: [rogue], amount: -1000, reason: 'Correction' }));
    expect(ledger.characters[rogue].xp).toBe(0);
    expect(ledger.log).toHaveLength(2);
  });

  it('starts a character without entries at the threshold of its level', () => {
    const start = (characterId: string) => (characterId === hero ? 2700 : 0);
    expect(standingOf(emptyLedger(), hero, [], { advancement: 'xp', playerAdvancement: 'none' }, start)).toEqual({ xp: 2700, level: null });
    const first = addLedgerEntry(emptyLedger(), entry({ characters: [hero, rogue] }), start);
    expect(first.characters[hero].xp).toBe(3000);
    expect(first.characters[rogue].xp).toBe(300);
    // Once the ledger holds the character, the start value no longer counts
    expect(addLedgerEntry(first, entry({ id: id(101) }), () => 9999).characters[hero].xp).toBe(3300);
  });

  it('replaces the granted level, also with a lower one', () => {
    let ledger = addLedgerEntry(emptyLedger(), entry({ kind: 'level', amount: 5 }));
    ledger = addLedgerEntry(ledger, entry({ id: id(101), kind: 'level', amount: 4 }));
    expect(ledger.characters[hero].level).toBe(4);
  });

  it('round-trips through the parser and rejects invalid ledgers', () => {
    const ledger = addLedgerEntry(emptyLedger(), entry({ request: id(300) }));
    expect(parseAdvancementLedger(JSON.parse(JSON.stringify(ledger)))).toEqual({ ok: true, value: ledger });
    expect(parseAdvancementLedger({ ...ledger, extra: 1 }).ok).toBe(false);
    expect(parseAdvancementLedger({ ...ledger, characters: { [hero]: { xp: -1, level: null } } }).ok).toBe(false);
    expect(parseAdvancementLedger({ ...ledger, log: [{ ...ledger.log[0], kind: 'level', amount: 21 }] }).ok).toBe(false);
    expect(parseAdvancementLedger({ ...ledger, log: [{ ...ledger.log[0], amount: 0 }] }).ok).toBe(false);
  });
});

describe('xpTotalEntry', () => {
  const meta = { id: 'e1', at: '2026-12-14T10:00:00.000Z', by: 'dm', reason: 'Changed on the character sheet' };

  it('writes the difference to the shown total, also downwards', () => {
    expect(xpTotalEntry('c1', 300, 900, meta)).toEqual({ ...meta, kind: 'xp', characters: ['c1'], amount: 600 });
    expect(xpTotalEntry('c1', 900, 450, meta)?.amount).toBe(-450);
    const ledger = addLedgerEntry(emptyLedger(), xpTotalEntry('c1', 0, 2_700, meta)!);
    expect(ledger.characters.c1.xp).toBe(2_700);
  });

  it('writes nothing for an unchanged total and clamps the range', () => {
    expect(xpTotalEntry('c1', 900, 900, meta)).toBeNull();
    expect(xpTotalEntry('c1', 100, -50, meta)?.amount).toBe(-100);
  });
});

describe('players entries', () => {
  it('accepts positive XP and level requests only', () => {
    expect(parseAdvancementRequest(request(1).request)).not.toBeNull();
    expect(parseAdvancementRequest({ ...request(1).request, amount: -50 })).toBeNull();
    expect(parseAdvancementRequest({ ...request(1).request, extra: 1 })).toBeNull();
    expect(parseAdvancementRequest({ ...request(1).request, kind: 'level', amount: 3 })).not.toBeNull();
    expect(parseAdvancementRequest({ ...request(1).request, characterId: 'nope' })).toBeNull();
  });

  it('keeps open requests of the character owner that were not answered', () => {
    const owners = new Map([[hero, player]]);
    const answered = rejectRequest(emptyLedger(), id(201));
    const list = [request(1), request(2), request(3, {}, dm)];
    expect(openRequests(answered, list, owners).map((item) => item.id)).toEqual([id(202)]);
  });

  it('counts an answered request only once', () => {
    const folded = addLedgerEntry(emptyLedger(), entryForRequest(request(1), id(101), at));
    const again = addLedgerEntry(folded, entryForRequest(request(1), id(102), at));
    expect(again).toBe(folded);
    expect(again.characters[hero].xp).toBe(100);
  });

  it('counts trusted XP entries until a DM folds them in', () => {
    const rules = { advancement: 'xp' as const, playerAdvancement: 'trusted' as const };
    const pending = [request(1)];
    expect(standingOf(emptyLedger(), hero, pending, rules).xp).toBe(100);
    expect(standingOf(emptyLedger(), hero, pending, { ...rules, playerAdvancement: 'propose' }).xp).toBe(0);
    const folded = addLedgerEntry(emptyLedger(), entryForRequest(pending[0], id(400), at));
    expect(folded.handled).toEqual([id(201)]);
    expect(folded.log[0].by).toBe(player);
    expect(standingOf(folded, hero, openRequests(folded, pending, new Map([[hero, player]])), rules).xp).toBe(100);
  });
});

describe('advancementWaiting', () => {
  const xp = { advancement: 'xp', playerAdvancement: 'propose' } as const;
  const milestone = { advancement: 'milestone', playerAdvancement: 'propose' } as const;

  it('never flags free advancement', () => {
    expect(advancementWaiting(emptyLedger(), hero, 1, [request(1)], { advancement: 'free', playerAdvancement: 'propose' })).toBe(false);
  });

  it('flags a level the XP already reached', () => {
    const ledger = addLedgerEntry(emptyLedger(), entry({ amount: 300 }));
    expect(advancementWaiting(ledger, hero, 1, [], xp)).toBe(true);
    expect(advancementWaiting(ledger, hero, 2, [], xp)).toBe(false);
  });

  it('flags a granted level above the sheet', () => {
    const ledger = addLedgerEntry(emptyLedger(), entry({ kind: 'level', amount: 3 }));
    expect(advancementWaiting(ledger, hero, 2, [], milestone)).toBe(true);
    expect(advancementWaiting(ledger, hero, 3, [], milestone)).toBe(false);
  });

  it('flags an entry that waits for a DM, only for its character', () => {
    expect(advancementWaiting(emptyLedger(), hero, 1, [request(1)], xp)).toBe(true);
    expect(advancementWaiting(emptyLedger(), rogue, 1, [request(1)], xp)).toBe(false);
  });

  it('counts trusted XP entries instead of flagging them as waiting', () => {
    const trusted = { advancement: 'xp', playerAdvancement: 'trusted' } as const;
    expect(advancementWaiting(emptyLedger(), hero, 1, [request(1, { amount: 100 })], trusted)).toBe(false);
    expect(advancementWaiting(emptyLedger(), hero, 1, [request(1, { amount: 300 })], trusted)).toBe(true);
  });
});

describe('XP gifts (phase M6)', () => {
  const gift = 'feat.test-tome.gift.gift@3';

  it('adds a gift once per character and level, also on a retry', () => {
    const once = addXpGift(emptyLedger(), hero, gift, entry({ amount: 50 }), () => 900);
    expect(once.characters[hero].xp).toBe(950);
    expect(once.gifts).toEqual({ [hero]: [gift] });
    expect(addXpGift(once, hero, gift, entry({ id: id(101), amount: 50 }))).toBe(once);
    // Other entries keep the booked gifts
    expect(addLedgerEntry(once, entry({ id: id(102), amount: 10 })).gifts).toEqual({ [hero]: [gift] });
  });

  it('parses ledgers with and without booked gifts and rejects bad ones', () => {
    const stored = addXpGift(emptyLedger(), hero, gift, entry({ amount: 50 }));
    expect(parseAdvancementLedger(JSON.parse(JSON.stringify(stored)))).toEqual({ ok: true, value: stored });
    expect(parseAdvancementLedger(emptyLedger()).ok).toBe(true);
    expect(parseAdvancementLedger({ ...stored, gifts: { [hero]: ['no level'] } }).ok).toBe(false);
    expect(parseAdvancementLedger({ ...stored, gifts: { 'not-a-uuid': [gift] } }).ok).toBe(false);
    expect(parseAdvancementLedger({ ...stored, extra: 1 }).ok).toBe(false);
  });
});
