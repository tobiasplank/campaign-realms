/**
 * The labels of papers on the table of a trade (tradePaperWire.ts): how a
 * paper looks from outside, sealed for both sides and the DM roles by
 * whoever lays it down. A label is a claim: the page of a Dungeon Master
 * compares it with the document before anything changes hands
 * (src/lib/documents/tradeSteps.ts).
 */
import type { Identity } from '../crypto/identity';
import { generateRawAesKey } from '../crypto/aes';
import { uuidV7 } from '../crypto/campaignContent';
import { openInventoryChange, sealInventoryChange, unwrapInventoryKey, wrapInventoryKeyFor, type InventoryContext, type InventoryRecipient } from '../crypto/inventory';
import type { HybridPrivateKeys, HybridPublicKeys } from '../crypto/types';
import { isObject } from '../validate';
import type { CampaignKeys } from './keys';
import { parseLook, type PaperLook } from './paperLook';
import type { LaidPaperWrite, StoredTradePaper, TradePapersAnswer } from './tradePaperWire';
import type { TradeSide } from './tradeWire';

/** A document the reader holds, chosen for the table */
export interface PaperDraft {
  documentId: string;
  textId: string;
  look: PaperLook;
}

/** A paper on the table as the reader sees it */
export interface TablePaper {
  id: string;
  tradeId: string;
  side: TradeSide;
  giverId: string;
  /** Only on the reader's own side and for DM roles */
  documentId: string | null;
  /** Null when the label can't be read */
  look: PaperLook | null;
  /** The document was deleted: the trade can't happen with it any more */
  gone: boolean;
}

/** The sides' copies belong to no version of the DM key */
const SIDE_KEY_VERSION = 0;

const contextOf = (campaignId: string, paperId: string): InventoryContext => ({ campaignId, holder: `trade-paper:${paperId}` });

export function parseLabel(value: unknown): PaperLook | null {
  if (!isObject(value) || value.v !== 1) return null;
  const { v: _v, ...look } = value;
  return parseLook(look);
}

export async function layPapers(campaignId: string, keys: CampaignKeys, identity: Identity, papers: readonly PaperDraft[], sides: Record<TradeSide, HybridPublicKeys | null>): Promise<LaidPaperWrite[]> {
  if (papers.length === 0) return [];
  const { from, to } = sides;
  const dmKeys = keys.state.dmPublicKeys;
  const dmKeyVersion = keys.state.versions.dm;
  if (!from || !to || !dmKeys || !dmKeyVersion) throw new Error('keys-missing');
  return Promise.all(
    papers.map(async ({ documentId, textId, look }) => {
      const id = uuidV7();
      const ctx = contextOf(campaignId, id);
      const key = generateRawAesKey();
      const [sealed, fromWrappedKey, toWrappedKey, dmWrappedKey] = await Promise.all([
        sealInventoryChange(key, ctx, { v: 1, ...look }, identity.signingKeys),
        wrapInventoryKeyFor(key, ctx, { member: 'from' }, SIDE_KEY_VERSION, from),
        wrapInventoryKeyFor(key, ctx, { member: 'to' }, SIDE_KEY_VERSION, to),
        wrapInventoryKeyFor(key, ctx, 'dm', dmKeyVersion, dmKeys),
      ]);
      return { id, documentId, textId, ...sealed, fromWrappedKey, toWrappedKey, dmWrappedKey, dmKeyVersion };
    }),
  );
}

async function openLabel(campaignId: string, paper: StoredTradePaper, authors: TradePapersAnswer['authors'], reader: { recipient: InventoryRecipient; keyVersion: number; privateKeys: HybridPrivateKeys }): Promise<PaperLook | null> {
  const author = paper.authorId ? authors[paper.authorId] : undefined;
  if (!author) return null;
  const ctx = contextOf(campaignId, paper.id);
  try {
    const key = await unwrapInventoryKey(paper.wrappedKey, ctx, reader.recipient, reader.keyVersion, reader.privateKeys);
    return parseLabel(await openInventoryChange(key, ctx, paper.sealed, author));
  } catch {
    return null;
  }
}

/**
 * Papers with what stands on them. `keys` for DM roles; members open the
 * copy of the side their character `sideOf` is on.
 */
export async function openTradePapers(campaignId: string, { papers, authors }: TradePapersAnswer, identity: Identity, keys: CampaignKeys | null, sideOf: (tradeId: string) => TradeSide | null): Promise<TablePaper[]> {
  return Promise.all(
    papers.map(async (paper): Promise<TablePaper> => {
      const { id, tradeId, side, giverId, documentId, gone, dmKeyVersion } = paper;
      const mine = sideOf(tradeId);
      let look: PaperLook | null = null;
      if (dmKeyVersion !== null) {
        // Sealed for the DM key of its time; after a change of that key nobody can open this copy
        if (keys?.dmKeypair && keys.keys.dm?.version === dmKeyVersion) look = await openLabel(campaignId, paper, authors, { recipient: 'dm', keyVersion: dmKeyVersion, privateKeys: keys.dmKeypair.privateKeys });
      } else if (mine) look = await openLabel(campaignId, paper, authors, { recipient: { member: mine }, keyVersion: SIDE_KEY_VERSION, privateKeys: identity.privateKeys });
      return { id, tradeId, side, giverId, documentId, look, gone };
    }),
  );
}
