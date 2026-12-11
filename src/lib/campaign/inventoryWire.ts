/**
 * Wire format of /api/campaigns/<id>/inventory (phase P2c). Binary fields
 * are base64; the server never sees coins or items.
 */
import type { SealedInventoryChange } from '../crypto/inventory';
import type { HybridPublicKeys, SigningPublicKeys } from '../crypto/types';

export interface StoredInventoryEntry {
  id: string;
  characterId: string;
  authorId: string;
  /** Who wrote it, as the server recorded it: DM roles change anything, owners only exchange coins */
  authorRole: 'dm' | 'owner';
  status: 'pending' | 'applied' | 'declined' | 'withdrawn';
  distributionId: string | null;
  dmKeyVersion: number;
  dmWrappedKey: string;
  /** Key wrapped for the owner of the character */
  ownerWrappedKey: string;
  sealed: SealedInventoryChange;
  createdAt: string;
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
}

/** One entry of a DM change, as the browser sends it */
export interface InventoryEntryWrite {
  characterId: string;
  dmKeyVersion: number;
  dmWrappedKey: string;
  ownerWrappedKey: string;
  iv: string;
  ciphertext: string;
  signature: string;
}

export type InventoryWrite =
  | { distributionId: string | null; entries: InventoryEntryWrite[] }
  /** The owner exchanges coins of their own character */
  | { exchange: InventoryEntryWrite };

export const INVENTORY_STATUSES = ['pending', 'applied', 'declined', 'withdrawn'] as const;
export const toInventoryStatus = (value: unknown): StoredInventoryEntry['status'] | null =>
  (INVENTORY_STATUSES as readonly unknown[]).includes(value) ? (value as StoredInventoryEntry['status']) : null;
