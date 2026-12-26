/**
 * Secure In-Memory Keystore
 * Holds unlocked private keys and symmetric campaign keys exclusively
 * in transient RAM during an active browser session.
 * Zeroizes sensitive memory buffers on lock, logout, or session reset.
 */

import { zeroize } from './encoding';
import type { HybridPrivateKeys, HybridPublicKeys, SigningPrivateKeys } from './types';

class CryptoMemoryStore {
  private userId: string | null = null;
  private hybridPrivateKeys: HybridPrivateKeys | null = null;
  private hybridPublicKeys: HybridPublicKeys | null = null;
  private campaignKeys: Map<string, Uint8Array> = new Map();
  private dmSplitKeys: Map<string, Uint8Array> = new Map();

  /**
   * Returns whether the identity keypair is currently unlocked in memory
   */
  public isUnlocked(): boolean {
    return this.hybridPrivateKeys !== null && this.userId !== null;
  }

  /** The account whose keys are unlocked */
  public getUserId(): string | null {
    return this.userId;
  }

  /**
   * Sets the unlocked identity keypair for the active user
   */
  public setIdentity(
    userId: string,
    privateKeys: HybridPrivateKeys,
    publicKeys: HybridPublicKeys
  ): void {
    this.userId = userId;
    this.hybridPrivateKeys = privateKeys;
    this.hybridPublicKeys = publicKeys;
  }

  /**
   * Retrieves the unlocked private keys (throws if locked)
   */
  public getPrivateKeys(): HybridPrivateKeys {
    if (!this.hybridPrivateKeys) {
      throw new Error('Identity vault is locked. Unlock required.');
    }
    return this.hybridPrivateKeys;
  }

  /**
   * Retrieves the unlocked signing keys (throws if locked or if the vault
   * predates signing keys; see `ensureSigningKeys`)
   */
  public getSigningKeys(): SigningPrivateKeys {
    const keys = this.getPrivateKeys();
    if (!keys.ed25519PrivateKey || !keys.mldsaSecretKey) {
      throw new Error('Identity vault has no signing keys. Upgrade required.');
    }
    return { ed25519PrivateKey: keys.ed25519PrivateKey, mldsaSecretKey: keys.mldsaSecretKey };
  }

  /**
   * Retrieves public keys
   */
  public getPublicKeys(): HybridPublicKeys | null {
    return this.hybridPublicKeys;
  }

  /**
   * Stores an unlocked campaign master key
   */
  public setCampaignKey(campaignId: string, keyBytes: Uint8Array): void {
    this.campaignKeys.set(campaignId, keyBytes);
  }

  /**
   * Retrieves an unlocked campaign master key
   */
  public getCampaignKey(campaignId: string): Uint8Array | undefined {
    return this.campaignKeys.get(campaignId);
  }

  /**
   * Stores an unlocked DM split key
   */
  public setDmSplitKey(campaignId: string, keyBytes: Uint8Array): void {
    this.dmSplitKeys.set(campaignId, keyBytes);
  }

  /**
   * Retrieves an unlocked DM split key
   */
  public getDmSplitKey(campaignId: string): Uint8Array | undefined {
    return this.dmSplitKeys.get(campaignId);
  }

  /**
   * Wipes all keys from memory and zeroizes byte buffers
   */
  public lock(): void {
    for (const key of this.campaignKeys.values()) {
      zeroize(key);
    }
    this.campaignKeys.clear();

    for (const key of this.dmSplitKeys.values()) {
      zeroize(key);
    }
    this.dmSplitKeys.clear();

    this.userId = null;
    this.hybridPrivateKeys = null;
    this.hybridPublicKeys = null;
  }
}

export const cryptoMemoryStore = new CryptoMemoryStore();
