/** Papers on the table of a trade: what each side can read, and what a DM page makes of them */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { server } = vi.hoisted(() => ({ server: { laid: { papers: [] as unknown[], authors: {} }, sent: [] as unknown[][], refuse: [] as number[], steps: { state: 'ready', steps: [{ paperId: 'p' }] } as unknown, look: (): unknown => null } }));
vi.mock('../trades', async (load) => ({ ...(await load<typeof import('../trades')>()), fetchTrades: async () => ({ trades: [], laid: server.laid }) }));
vi.mock('../inventoryStore', async (load) => {
  const store = await load<typeof import('../inventoryStore')>();
  return {
    ...store,
    checkTransfer: async (_campaign: string, ...rest: unknown[]) => {
      server.sent.push(rest);
      const status = server.refuse.shift();
      if (status) throw new store.InventoryError(status, 'refused', status === 409 ? 'trade_papers' : null);
      return true;
    },
  };
});
vi.mock('../../documents/tradeSteps', () => ({ tradeSteps: async () => server.look() ?? server.steps }));

import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import type { Identity } from '../../crypto/identity';
import { peekShared, setCampaignLive, share } from '../../api/shared';
import { DOCUMENT_KINDS, DOCUMENT_LIMITS, SEAL_COLORS } from '../../documents/document';
import { parseInventoryChange } from '../inventory';
import type { OpenedEntry } from '../inventoryStore';
import type { CampaignKeys } from '../keys';
import { COVER_MAX, PAPER_KINDS, PAPER_SEALS, type PaperLook } from '../paperLook';
import { layPapers, openTradePapers, parseLabel } from '../tradePapers';
import { LABEL_BYTES, parseLaidPapers, type LaidPaperWrite, type StoredTradePaper } from '../tradePaperWire';
import { confirmTransfer, type WaitingTransfer } from '../transferChecks';
import { base64ByteLength } from '../../characters/wire';

const id = (n: number) => `01a2a900-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const [CAMPAIGN, TRADE, TABLE, DOC, TEXT, MIRA, TAM] = [1, 2, 3, 4, 5, 6, 7].map(id);

const person = () => {
  const hybrid = generateHybridKeypair();
  const signing = generateSigningKeypair();
  return { publicKeys: serializePublicKeys(hybrid), signingPublic: serializeSigningPublicKeys(signing), identity: { userId: id(20), privateKeys: serializePrivateKeys(hybrid), signingKeys: serializeSigningPrivateKeys(signing) } as unknown as Identity };
};
const [mira, tam, dm] = [person(), person(), person()];
const dmKeys = (version = 3) => ({ keys: { dm: { version } }, dmKeypair: { privateKeys: dm.identity.privateKeys }, state: { versions: { dm: version }, dmPublicKeys: dm.publicKeys } }) as unknown as CampaignKeys;

const LOOK: PaperLook = { kind: 'letter', cover: 'To Master Reeve', seal: 'blue', sealed: true };
let laid: LaidPaperWrite[];
const stored = (wrappedKey: string, change: Partial<StoredTradePaper> = {}): StoredTradePaper => {
  const { id: paper, iv, ciphertext, signature } = laid[0];
  return { id: paper, tradeId: TRADE, distributionId: TABLE, side: 'from', giverId: MIRA, documentId: null, gone: false, sealed: { iv, ciphertext, signature }, authorId: 'mira', wrappedKey, dmKeyVersion: null, ...change };
};
const open = (paper: StoredTradePaper, reader: typeof mira, keys: CampaignKeys | null, side: 'from' | 'to' | null, author = mira) =>
  openTradePapers(CAMPAIGN, { papers: [paper], authors: { mira: author.signingPublic } }, reader.identity, keys, () => side).then(([opened]) => opened.look);

beforeAll(async () => {
  laid = await layPapers(CAMPAIGN, dmKeys(), mira.identity, [{ documentId: DOC, textId: TEXT, look: LOOK }], { from: mira.publicKeys, to: tam.publicKeys });
});

describe('labels of papers', () => {
  it('open for both sides and the DM roles, each with their own copy only', async () => {
    const [paper] = laid;
    expect(await open(stored(paper.fromWrappedKey), mira, null, 'from')).toEqual(LOOK);
    expect(await open(stored(paper.toWrappedKey), tam, null, 'to')).toEqual(LOOK);
    expect(await open(stored(paper.dmWrappedKey, { dmKeyVersion: 3 }), dm, dmKeys(), null)).toEqual(LOOK);
    expect(await open(stored(paper.toWrappedKey), tam, null, 'from')).toBeNull();
    expect(await open(stored(paper.fromWrappedKey), tam, null, 'to')).toBeNull();
    // After a change of the DM key, and with somebody else's signature
    expect(await open(stored(paper.dmWrappedKey, { dmKeyVersion: 3 }), dm, dmKeys(4), null)).toBeNull();
    expect(await open(stored(paper.toWrappedKey), tam, null, 'to', tam)).toBeNull();
  });

  it('are always the same size and pass the check of the route', async () => {
    const long = await layPapers(CAMPAIGN, dmKeys(), mira.identity, [{ documentId: DOC, textId: TEXT, look: { kind: 'charter', cover: '\u0001'.repeat(COVER_MAX), seal: 'green', sealed: true } }], { from: mira.publicKeys, to: tam.publicKeys });
    for (const papers of [laid, long]) {
      expect(base64ByteLength(papers[0].ciphertext, 4096)).toBe(LABEL_BYTES);
      expect(parseLaidPapers(papers)).toEqual(papers);
    }
    expect([COVER_MAX, PAPER_KINDS, PAPER_SEALS]).toEqual([DOCUMENT_LIMITS.cover, DOCUMENT_KINDS, SEAL_COLORS]);
  });

  it('refuses odd labels and papers', () => {
    expect(parseLabel({ v: 1, kind: 'note', cover: '' })).toEqual({ kind: 'note', cover: '' });
    expect(parseLabel({ v: 1, ...LOOK })).toEqual(LOOK);
    for (const bad of [{ v: 2 }, { title: 'y' }, { kind: 'scroll' }, { kind: undefined }, { cover: undefined }, { cover: 'x'.repeat(COVER_MAX + 1) }, { seal: 'gold' }, { sealed: false }]) expect(parseLabel({ v: 1, ...LOOK, ...bad }), JSON.stringify(bad)).toBeNull();
    expect(parseLabel(null)).toBeNull();
    const [paper] = laid;
    for (const bad of [{ extra: 1 }, { documentId: 'x' }, { textId: DOC }, { iv: 'AAAA' }, { ciphertext: 'AAAA' }, { signature: '' }, { dmWrappedKey: 'AAAA' }, { dmKeyVersion: 0 }]) expect(parseLaidPapers([{ ...paper, ...bad }]), JSON.stringify(bad)).toBeNull();
    expect(parseLaidPapers([])).toEqual([]);
    expect(parseLaidPapers([paper, paper])).toBeNull();
    expect(parseLaidPapers(Array.from({ length: 6 }, (_, n) => ({ ...paper, documentId: id(30 + n) })))).toBeNull();
  });

  it('cannot be laid for somebody without keys', async () => {
    await expect(layPapers(CAMPAIGN, dmKeys(), mira.identity, [{ documentId: DOC, textId: TEXT, look: LOOK }], { from: mira.publicKeys, to: null })).rejects.toThrow('keys-missing');
  });
});

describe('a trade with nothing but papers', () => {
  const nothing = { coins: {}, items: [] };
  const change = { v: 2, id: id(40), characterId: MIRA, ...nothing, reason: '', kind: 'trade', transfer: { [MIRA]: nothing, [TAM]: nothing } };
  it('is read only as a negotiation', () => {
    expect(parseInventoryChange({ ...change, offers: { [MIRA]: nothing, [TAM]: nothing } })).not.toBeNull();
    expect(parseInventoryChange(change)).toBeNull();
    expect(parseInventoryChange({ ...change, kind: 'deposit' })).toBeNull();
  });
});

describe('booking a trade', () => {
  const transfer = (gold: number, offers = true): WaitingTransfer => {
    const lines = { [MIRA]: { coins: gold ? { 'srd:gp': -gold } : {}, items: [] }, [TAM]: { coins: gold ? { 'srd:gp': gold } : {}, items: [] } };
    return { distributionId: TABLE, createdAt: '', entries: [MIRA, TAM].map((characterId) => ({ entry: { characterId }, change: { ...lines[characterId], kind: 'trade', ...(offers ? { offers: lines } : {}) } }) as unknown as OpenedEntry) };
  };
  const confirm = (gold: number, offers?: boolean) => confirmTransfer(CAMPAIGN, transfer(gold, offers), dmKeys(), dm.identity);
  beforeEach(() => {
    server.laid = { papers: [stored(laid[0].dmWrappedKey, { dmKeyVersion: 3 })], authors: { mira: mira.signingPublic } };
    server.sent = [];
    server.refuse = [];
    server.look = () => null;
    server.steps = { state: 'ready', steps: [{ paperId: 'p' }] };
  });

  it('sends the steps of its papers along', async () => {
    expect(await confirm(5)).toBe('confirmed');
    expect(server.sent).toEqual([[TABLE, true, [{ paperId: 'p' }]]]);
  });

  it('sends none for goods alone, and books no trade of nothing', async () => {
    server.laid.papers = [stored(laid[0].dmWrappedKey, { distributionId: id(50) })];
    expect(await confirm(5)).toBe('confirmed');
    expect(await confirm(5, false)).toBe('confirmed');
    expect(server.sent).toEqual([[TABLE, true, undefined], [TABLE, true, undefined]]);
    expect(await confirm(0)).toBe('missing');
    expect(server.sent).toHaveLength(2);
  });

  it('books nothing while a paper is missing or unreadable', async () => {
    for (const state of ['missing', 'waiting']) {
      server.steps = { state };
      expect(await confirm(5)).toBe(state);
    }
    expect(server.sent).toEqual([]);
  });

  it('never calls a paper missing by documents this page loaded earlier', async () => {
    setCampaignLive(CAMPAIGN, true);
    void share('documents', { campaignId: CAMPAIGN, tables: [] }, Promise.resolve('earlier'));
    server.look = () => (peekShared('documents') ? { state: 'missing' } : null);
    expect(await confirm(5)).toBe('confirmed');
    setCampaignLive(CAMPAIGN, false);
  });

  it('looks once more after a conflict, not more often', async () => {
    server.refuse = [409];
    expect(await confirm(5)).toBe('confirmed');
    server.refuse = [409, 409];
    // The code tells the log that the server's text is for the member to read
    await expect(confirm(5)).rejects.toMatchObject({ code: 'trade_papers', message: 'refused' });
    server.refuse = [500];
    await expect(confirm(5)).rejects.toMatchObject({ code: null });
    expect(server.sent).toHaveLength(5);
  });
});
