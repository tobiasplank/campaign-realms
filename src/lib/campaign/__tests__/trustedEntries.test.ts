import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Identity } from '../../crypto/identity';
import { addLedgerEntry, emptyLedger, type AdvancementLedger, type AdvancementRequest } from '../advancements';
import { DEFAULT_CHARACTER_RULES } from '../rules';
import type { CampaignKeys } from '../keys';

/** The campaign as the server holds it, shared by every DM page of the test */
const server = vi.hoisted(() => ({
  rules: {} as object,
  ledger: null as { value: unknown; revision: number } | null,
  messages: [] as { id: string; senderId: string; senderName: null; keyVersion: number; iv: string; ciphertext: string; createdAt: string }[],
  records: [] as object[],
  /** Sheet level by character; missing: the sheet can't be opened */
  levels: {} as Record<string, number>,
  saves: 0,
  /** Whether this page has the key from before the key change */
  olderKey: true,
  /** Runs once after the next save, for what happens in the same moment */
  afterSave: null as (() => void) | null,
}));

vi.mock('../../api/client', () => ({ fetchWire: async () => ({ rules: server.rules }) }));
vi.mock('../rollStream', () => ({ fetchStreamMessages: async () => server.messages, postStreamMessage: vi.fn() }));
vi.mock('../memberKeys', () => ({ fetchMemberKeys: async () => [PLAYER, id(4)].map((userId) => ({ userId, publicKeys: {} })) }));
vi.mock('../../api/request', () => ({ apiFetch: async () => ({ ok: true }) }));
vi.mock('../../crypto/signing', () => ({ signHybrid: vi.fn(), verifyHybrid: () => true }));
vi.mock('../../crypto/campaignCrypto', () => ({
  encryptCampaignMessage: vi.fn(),
  decryptCampaignMessage: async (key: Uint8Array, ciphertext: string) => {
    const { version, request } = JSON.parse(ciphertext) as { version: number; request: object };
    if (key[0] !== version) throw new Error('wrong key');
    return { request, signature: '' };
  },
}));
vi.mock('../keys', () => ({ loadOlderCampaignKeys: async () => new Map(server.olderKey ? [['campaign:1', new Uint8Array([1])]] : []) }));
vi.mock('../../characters/client', () => ({ fetchCampaignRecords: async () => server.records }));
vi.mock('../../characters/sharing', () => ({
  openGrantedSection: async (id: string) => (server.levels[id] ? { ok: true, value: { build: { level: server.levels[id] } } } : { ok: false, reason: 'locked' }),
}));
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));
vi.mock('../../campaignContent/client', () => {
  class ContentRequestError extends Error {
    constructor(readonly status: number, message: string) {
      super(message);
    }
  }
  return {
    ContentRequestError,
    fetchCampaignContent: async () => (server.ledger ? [server.ledger] : []),
    openCampaignContent: async (_kinds: unknown, record: { value: unknown; revision: number }) => ({ ok: true, value: { kind: 'advancements', payload: record.value }, handle: record.revision }),
    saveCampaignContent: async (_kinds: unknown, { payload, previous }: { payload: unknown; previous?: number }) => {
      if ((server.ledger?.revision ?? undefined) !== previous) throw new ContentRequestError(409, 'conflict');
      server.saves += 1;
      server.ledger = { value: payload, revision: (previous ?? 0) + 1 };
      server.afterSave?.();
      server.afterSave = null;
      return server.ledger.revision;
    },
  };
});

const { awardInLedger, openXpProposals, processTrustedEntries } = await import('../trustedEntries');
const { loadLedger, setXpTotal } = await import('../advancementStore');
const { setGrantedLevel } = await import('../grantedLevels');

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PLAYER = id(2);
const HERO = id(10);
const ROGUE = id(11);
const CAMPAIGN = id(1);
const identity = { userId: id(3) } as Identity;
const keys = { keys: { campaign: { key: new Uint8Array([2]), version: 2 } }, dmKeypair: {} } as unknown as CampaignKeys;
const trusted = { ...DEFAULT_CHARACTER_RULES, advancement: 'xp', playerAdvancement: 'trusted' } as const;

const message = (n: number, patch: Partial<AdvancementRequest> = {}, version = 2, senderId = PLAYER) => ({
  id: id(200 + n),
  senderId,
  senderName: null,
  keyVersion: version,
  iv: '',
  ciphertext: JSON.stringify({ version, request: { v: 1, kind: 'xp', characterId: HERO, amount: 100, reason: '', ...patch } }),
  createdAt: `2026-12-14T10:0${n}:00.000Z`,
});
const record = (character: string) => ({ id: character, owner: { id: PLAYER, signingKeys: null }, sections: {} });
let next = 900;
const run = () => processTrustedEntries(CAMPAIGN, keys, identity, () => ({ id: id(next++), at: '2026-12-28T10:00:00.000Z' }));
const stored = () => server.ledger?.value as AdvancementLedger;

beforeEach(() => {
  Object.assign(server, { rules: trusted, ledger: null, messages: [message(1), message(2, { amount: 50 })], records: [record(HERO), record(ROGUE)], levels: { [HERO]: 2 }, saves: 0, olderKey: true, afterSave: null });
});

describe('taking over entered experience points', () => {
  it('books what waits once and has nothing to do afterwards', async () => {
    await run();
    expect(stored().characters[HERO]).toEqual({ xp: 450, level: null });
    await run();
    expect(server.saves).toBe(1);
  });

  it('counts once when several DM pages start together', async () => {
    await Promise.all([run(), run(), run()]);
    expect(stored().characters[HERO].xp).toBe(450);
    expect(stored().log).toHaveLength(2);
    expect(server.saves).toBe(1);
  });

  it('reads entries from before a key change', async () => {
    server.messages = [message(1, {}, 1), message(2)];
    await run();
    expect(stored().characters[HERO].xp).toBe(500);
  });

  it('leaves entries it may not or cannot judge', async () => {
    server.messages = [message(1, { characterId: ROGUE }), message(2, {}, 2, id(4)), message(3, { kind: 'level', amount: 3 })];
    await run();
    expect(server.saves).toBe(0);
    // The sheet opens later: the entry is still there
    server.levels[ROGUE] = 1;
    await run();
    expect(stored().characters).toEqual({ [ROGUE]: { xp: 100, level: null } });
  });

  it('does nothing where a DM role answers the entries', async () => {
    server.rules = { ...trusted, playerAdvancement: 'propose' };
    await run();
    expect(server.saves).toBe(0);
    expect(await openXpProposals(CAMPAIGN, keys, identity)).toBe(2);
    server.ledger = { value: { ...emptyLedger(), handled: [id(201)] }, revision: 1 };
    expect(await openXpProposals(CAMPAIGN, keys, identity)).toBe(1);
  });

  it('keeps the total a DM role sets, also below what still waited', async () => {
    const input = { campaignId: CAMPAIGN, characterId: HERO, ownerId: PLAYER, level: 2, rules: trusted, reason: '' };
    await setXpTotal({ ...input, total: 20 }, keys, identity);
    expect(stored().characters[HERO].xp).toBe(20);
    await run();
    expect(stored().characters[HERO].xp).toBe(20);
  });
});

describe('awards beside entered experience points', () => {
  const awardAt = async (level: number | undefined, amount: number, character = HERO) =>
    awardInLedger(CAMPAIGN, keys, identity, await loadLedger(CAMPAIGN, keys, identity), new Map([[character, level]]), (current, startXp) =>
      addLedgerEntry(current, { id: id(next++), at: '2026-12-28T10:00:00.000Z', by: identity.userId, kind: 'xp', characters: [character], amount, reason: '' }, startXp),
    );
  const award = (amount: number) => awardAt(2, amount);
  // Entered at level 1 and already used to reach level 2
  const usedUp = () => [message(1, { amount: 300, level: 1 })];

  it('takes in what a level up already used before the first award', async () => {
    server.messages = usedUp();
    await award(150);
    expect(stored().characters[HERO].xp).toBe(450);
    await run();
    expect(stored().characters[HERO].xp).toBe(450);
  });

  it('counts the same when the page takes over at the same time', async () => {
    server.messages = usedUp();
    await Promise.all([award(150), run()]);
    expect(stored().characters[HERO].xp).toBe(450);
  });

  it('starts at the known level when the sheet can not be read', async () => {
    server.levels = {};
    await award(150);
    await run();
    expect(stored().characters[HERO].xp).toBe(600);
  });

  it('saves nothing while the level of an awarded character is unknown', async () => {
    server.levels = {};
    await expect(awardAt(undefined, 10)).rejects.toMatchObject({ characterIds: [HERO] });
    expect(server.saves).toBe(0);
    // Where the ledger knows the character, no start is needed
    server.ledger = { value: { ...emptyLedger(), characters: { [HERO]: { xp: 300, level: null } } }, revision: 1 };
    await awardAt(undefined, 10);
    expect(stored().characters[HERO].xp).toBe(460);
  });

  it('reads the level from the sheet when the page does not know it', async () => {
    server.messages = [];
    await awardAt(undefined, 10);
    expect(stored().characters[HERO].xp).toBe(310);
  });

  it('leaves others alone whose older entry this page can not read', async () => {
    server.olderKey = false;
    server.messages = [message(1, { amount: 300, level: 1 }, 1), message(2, { amount: 50, level: 2 })];
    await awardAt(1, 10, ROGUE);
    expect(stored().characters).toEqual({ [ROGUE]: { xp: 10, level: null } });
    server.olderKey = true;
    await run();
    expect(stored().characters[HERO].xp).toBe(350);
  });

  it('leaves others alone whose sheet can not be read', async () => {
    server.levels = {};
    server.messages = [message(1, { amount: 50, level: 2 })];
    await awardAt(1, 10, ROGUE);
    expect(stored().characters).toEqual({ [ROGUE]: { xp: 10, level: null } });
    server.levels[HERO] = 2;
    await run();
    expect(stored().characters[HERO].xp).toBe(350);
  });

  it('leaves proposals to the DM role', async () => {
    server.rules = { ...trusted, playerAdvancement: 'propose' };
    await award(150);
    expect(stored().characters[HERO].xp).toBe(450);
    expect(stored().handled).toEqual([]);
  });
});

describe('a page without an older key', () => {
  beforeEach(() => {
    server.olderKey = false;
    server.messages = [message(1, { amount: 300, level: 1 }, 1), message(2, { amount: 50, level: 2 })];
  });

  it('leaves the start of a character to a page that reads everything', async () => {
    await run();
    expect(server.saves).toBe(0);
    server.olderKey = true;
    await run();
    expect(stored().characters[HERO].xp).toBe(350);
  });

  it('goes on once the character has an entry or the old one is answered', async () => {
    server.ledger = { value: { ...emptyLedger(), characters: { [HERO]: { xp: 300, level: null } } }, revision: 1 };
    await run();
    expect(stored().characters[HERO].xp).toBe(350);
    server.ledger = { value: { ...emptyLedger(), handled: [id(201)] }, revision: 1 };
    await run();
    expect(stored().characters[HERO].xp).toBe(350);
  });

  it('is not held up by an entry of another player', async () => {
    server.records = [record(HERO), { ...record(ROGUE), owner: { id: id(4), signingKeys: null } }];
    server.messages = [message(1, { characterId: ROGUE }, 1, id(4)), message(2)];
    await run();
    expect(stored().characters[HERO].xp).toBe(400);
  });
});

describe('granting levels', () => {
  const milestone = { ...DEFAULT_CHARACTER_RULES, advancement: 'milestone', playerAdvancement: 'propose' } as const;
  const change = (from: number, to: number) => setGrantedLevel({ campaignId: CAMPAIGN, characterId: HERO, ownerId: PLAYER, level: 2, rules: milestone, from, to, reason: '' }, keys, identity);
  beforeEach(() => {
    Object.assign(server, { rules: milestone, messages: [] });
  });

  it('grants a level and takes it back', async () => {
    expect(await change(2, 3)).toBe('done');
    expect(await change(3, 2)).toBe('done');
    expect(stored().characters[HERO].level).toBe(2);
    expect(await change(3, 2)).toBe('changed');
  });

  it('says so when the player has levelled up before or in the same moment', async () => {
    await change(2, 3);
    server.levels[HERO] = 3;
    expect(await change(3, 2)).toBe('leveled');
    expect(stored().characters[HERO].level).toBe(3);
    server.levels[HERO] = 2;
    server.afterSave = () => (server.levels[HERO] = 3);
    expect(await change(3, 2)).toBe('leveled');
  });
});
