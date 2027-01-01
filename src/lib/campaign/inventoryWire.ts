/**
 * Wire format of /api/campaigns/<id>/inventory (phase P2c). Binary fields
 * are base64; the server never sees coins or items.
 */
import type { SealedInventoryChange } from '../crypto/inventory';
import type { PaperStep } from '../documents/handover';
import { FREE_TEXT_ITEM_RULES, type FreeTextItemRule } from './inventory';
import type { HybridPublicKeys, SigningPublicKeys } from '../crypto/types';
import type { Origin } from '../crypto/formerMembers';
import { originWire } from '../crypto/originWire';
import { hybridKeysWire, signingKeysWire } from '../crypto/keysWire';
import { arr, bool, int, looseObject, nullable, obj, oneOf, record, str, type Parser } from '../api/wire';

export type InventoryAuthorRole = 'dm' | 'owner' | 'leader';
export type InventoryStatus = 'pending' | 'applied' | 'declined' | 'withdrawn';
/** Deposits, gifts and trades of members wait for a DM browser's check (audit WP-05c) */
export type InventoryCheckState = 'waiting' | 'confirmed' | 'declined';

/** `decidedBy` of what a member decided who deleted their account since; no id of anybody */
export const FORMER_DECIDER = 'former';

export interface StoredInventoryEntry {
  id: string;
  /** The holder: a character or a party storage (exactly one is set) */
  characterId: string | null;
  partyId: string | null;
  authorId: string;
  /** Who wrote it, as the server recorded it (see changeAllowed) */
  authorRole: InventoryAuthorRole;
  status: InventoryStatus;
  /** Groups the entries of one distribution or transfer */
  distributionId: string | null;
  /** DM key version the DM wrap is for; follows the current DM key after a re-wrap */
  dmKeyVersion: number;
  /** DM key version the readers' wraps are bound to (the version at insert, never changes) */
  readerKeyVersion: number;
  dmWrappedKey: string;
  /** Key wrapped for the caller: the character's owner or this party member; null for others */
  readerWrappedKey: string | null;
  sealed: SealedInventoryChange;
  createdAt: string;
  decidedBy: string | null;
  /** Only once the signature is gone with its author's account */
  origin?: Origin;
  /** The shop of a shop request (phase H) */
  shopId: string | null;
  /** Null for entries that need no check (and every entry written before WP-05c) */
  checkState: InventoryCheckState | null;
}

export interface InventoryOwner {
  id: string;
  publicKeys: HybridPublicKeys | null;
}

export interface InventoryResponse {
  entries: StoredInventoryEntry[];
  /** Signing keys of the entries' authors */
  authors: Record<string, SigningPublicKeys>;
  /** Owner of each requested character with the keys to wrap for */
  owners: Record<string, InventoryOwner>;
  /** Owners of the active member characters of each requested party */
  members: Record<string, InventoryOwner[]>;
  /**
   * A number per requested party storage that changes with everything that
   * counts in it (plan 06, section 5c), read before the entries. Missing
   * while the caller has no key for one of its entries.
   */
  storageChanges?: Record<string, number>;
  /** Who may write down text items (campaign rule `freeTextItems`) */
  textItems?: FreeTextItemRule;
  /** Whether the caller may ask for items (campaign rule `itemRequests`) */
  itemRequests?: boolean;
}

interface SealedEntryWrite {
  dmKeyVersion: number;
  dmWrappedKey: string;
  iv: string;
  ciphertext: string;
  signature: string;
}

export interface CharacterEntryWrite extends SealedEntryWrite {
  characterId: string;
  ownerWrappedKey: string;
}

export interface PartyEntryWrite extends SealedEntryWrite {
  partyId: string;
  recipients: { userId: string; wrappedKey: string }[];
}

export type InventoryEntryWrite = CharacterEntryWrite | PartyEntryWrite;

export type TransferKind = 'deposit' | 'withdrawal' | 'leader';
export type RequestDecision = 'applied' | 'declined' | 'withdrawn';
export type ConditionChangeMode = 'wear' | 'repair' | 'request';

export type InventoryWrite =
  /** DM roles: changes that count at once; `seen` holds the numbers (`storageChanges`) of the storages they take from */
  | { distributionId: string | null; entries: InventoryEntryWrite[]; seen?: Record<string, number> }
  /** DM roles hand out the loot of an ended fight; `known` is the latest distribution they saw. Without entries for Experience Points alone */
  | { loot: { encounterId: string; known: string | null; distributionId: string; entries: InventoryEntryWrite[] } }
  /** The owner exchanges coins of their own character */
  | { exchange: CharacterEntryWrite }
  /** The owner uses up consumables of their own character */
  | { use: CharacterEntryWrite }
  /** The owner picks up ammunition their own character shot */
  | { recover: CharacterEntryWrite }
  | { gift: CharacterEntryWrite }
  /** The owner writes down, renames or recounts text items of their own character */
  | { text: CharacterEntryWrite }
  /** The owner asks a DM role for an item (plan 06, phase 6); it never counts itself */
  | { askItem: CharacterEntryWrite }
  /** DM roles answer a request, with their own entry; the member who asked may withdraw it */
  | { decideItem: { distributionId: string; decision: 'applied' | 'declined'; answer: CharacterEntryWrite } | { distributionId: string; decision: 'withdrawn' } }
  /** The owner takes back an own entry of the last minutes (undo from the toast) */
  | { undo: string }
  /** Between a party storage and member characters; a leader names the storage's number */
  | { transfer: { partyId: string; kind: TransferKind; entries: InventoryEntryWrite[]; seen?: number } }
  /** A DM role or the leader decides a withdrawal; the member who asked may withdraw it. An approval names the storage's number */
  | { decide: { distributionId: string; decision: RequestDecision; seen?: number } }
  /** A member offers from a character they play to another character; the receiving side confirms */
  | { trade: { fromId: string; toId: string; entries: CharacterEntryWrite[] } }
  /** The receiving side accepts or declines an offer; the member who offered may withdraw it */
  | { decideTrade: { distributionId: string; decision: RequestDecision } }
  /** A confirmed negotiation names a step for each paper that lay on its table */
  | { checkTransfer: { distributionId: string; confirmed: boolean; papers?: PaperStep[] } }
  /** The owner moves own items to another condition stage (phase L): at once (wear, repair) or as a request */
  | { condition: { mode: ConditionChangeMode; entry: CharacterEntryWrite } }
  /** DM roles decide a repair request; the member who asked may withdraw it */
  | { decideCondition: { distributionId: string; decision: RequestDecision } }
  /** The owner asks to buy or sell in a shop (phase H); a DM browser books it */
  | { shopRequest: { shopId: string; entry: CharacterEntryWrite } }
  /** DM roles book or decline a shop request; the member who asked may withdraw it */
  | { decideShop: { distributionId: string; decision: RequestDecision } }
  /** Wraps party entries for members who joined later */
  | { share: { partyId: string; rows: { entryId: string; userId: string; wrappedKey: string }[] } }
  /** Entries of an NPC wrapped for `userId`; the server takes them only while that member reads the NPC */
  | { shareNpc: { characterId: string; userId: string; rows: { entryId: string; wrappedKey: string }[] } }
  /** Readers wrap their entries for the current DM key after a rotation */
  | { rewrapDm: { dmKeyVersion: number; rows: { entryId: string; wrappedKey: string }[] } }
  /** DM roles: entries whose DM wrap doesn't open, so their readers wrap them again (F-A5-3) */
  | { flagDmWraps: { entryIds: string[] } };

/** `code` of the answer 409 when a storage is no longer at the number a request names */
export const STORAGE_CHANGED = 'storage_changed';

/** `code` of the answer 409 when the loot of a fight was handed out meanwhile */
export const LOOT_DISTRIBUTED = 'loot_distributed';

/** `code` of the answer 409 when a trade with papers can't be booked as the page saw it (plan 07, phase 3) */
export const TRADE_REFUSALS = ['trade_papers', 'handover_conflict', 'transfer_side_gone'] as const;
export type TradeRefusal = (typeof TRADE_REFUSALS)[number];

/** Entries a DM browser reports as broken per request */
export const MAX_FLAGGED_WRAPS = 200;

/** An entry the caller reads that is still wrapped for an older DM key */
export interface StaleInventoryEntry {
  entryId: string;
  characterId: string | null;
  partyId: string | null;
  /** The key wrapped for the caller */
  wrappedKey: string;
  readerKeyVersion: number;
}

export const INVENTORY_STATUSES = ['pending', 'applied', 'declined', 'withdrawn'] as const;
export const toInventoryStatus = (value: unknown): InventoryStatus | null =>
  (INVENTORY_STATUSES as readonly unknown[]).includes(value) ? (value as InventoryStatus) : null;
export const toCheckState = (value: unknown): InventoryCheckState | null => (value === 'waiting' || value === 'confirmed' || value === 'declined' ? value : null);
export const toAuthorRole = (value: unknown): InventoryAuthorRole => (value === 'owner' || value === 'leader' ? value : 'dm');

// ---------------------------------------------------------------------------
// Response parsers (audit fix plan WP-21, F-A5-11)
// ---------------------------------------------------------------------------

const storedEntryWire: Parser<StoredInventoryEntry> = obj(
  {
    id: str,
    characterId: nullable(str),
    partyId: nullable(str),
    authorId: str,
    authorRole: oneOf(['dm', 'owner', 'leader'] as const),
    status: oneOf(['pending', 'applied', 'declined', 'withdrawn'] as const),
    distributionId: nullable(str),
    dmKeyVersion: int,
    readerKeyVersion: int,
    dmWrappedKey: str,
    readerWrappedKey: nullable(str),
    sealed: obj({ iv: str, ciphertext: str, signature: str }),
    createdAt: str,
    decidedBy: nullable(str),
    shopId: nullable(str),
    checkState: nullable(oneOf(['waiting', 'confirmed', 'declined'] as const)),
  },
  { origin: originWire },
);

const ownerWire: Parser<InventoryOwner> = obj({ id: str, publicKeys: nullable(hybridKeysWire) });

export const inventoryResponseWire: Parser<InventoryResponse> = looseObject({
  entries: arr(storedEntryWire),
  authors: record(signingKeysWire),
  owners: record(ownerWire),
  members: record(arr(ownerWire)),
}, { textItems: oneOf(FREE_TEXT_ITEM_RULES), itemRequests: bool, storageChanges: record(int) });

export const staleEntriesWire = looseObject({
  stale: arr(obj({ entryId: str, characterId: nullable(str), partyId: nullable(str), wrappedKey: str, readerKeyVersion: int })),
});

export const missingWrapsWire = looseObject({ missing: arr(obj({ entryId: str, userId: str })) });
export const npcTakeWire = looseObject({ missing: arr(obj({ entryId: str, characterId: str, dmKeyVersion: int })) });
export const missingChestWrapsWire = looseObject({ missing: arr(obj({ partyId: str, entryId: str, userId: str })) });
