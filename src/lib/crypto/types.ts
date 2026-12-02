/**
 * Cryptographic Type Definitions for CampaignRealms E2EE Architecture (Plan 005)
 */

export interface X25519Keypair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

export interface MlkemKeypair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export interface HybridKeypair {
  x25519: X25519Keypair;
  mlkem: MlkemKeypair;
}

export interface HybridPublicKeys {
  x25519PublicKey: string; // Base64
  mlkemPublicKey: string;   // Base64
  keyVersion?: number;
}

export interface HybridPrivateKeys {
  x25519PrivateKey: string; // Base64
  mlkemSecretKey: string;   // Base64
}

export interface HybridEncapsulationCiphertext {
  ephemeralX25519PublicKey: string; // Base64
  mlkemCiphertext: string;          // Base64
}

export interface AesEncryptedPayload {
  ciphertext: string; // Base64
  iv: string;         // Base64
  tag?: string;       // Base64 (if separate, otherwise embedded in ciphertext)
}

export interface EncryptedVaultPayload {
  version: number;
  vaultType: 'password_argon2id' | 'passkey_prf' | 'recovery_seed' | 'blinded_escrow';
  encryptedData: AesEncryptedPayload;
  kdfSalt: string;    // Base64
  iterations: number;
}

export interface UnlockedIdentity {
  userId: string;
  hybridKeypair: HybridKeypair;
  publicKeys: HybridPublicKeys;
}

export interface EncryptedCampaignKeyRecord {
  campaignId: string;
  userId: string;
  encapsulation: HybridEncapsulationCiphertext;
  encryptedKey: AesEncryptedPayload;
  keyVersion: number;
}

export interface SocialRecoveryShard {
  campaignId: string;
  ownerUserId: string;
  trusteeUserId: string;
  encryptedShard: AesEncryptedPayload;
  encapsulation: HybridEncapsulationCiphertext;
}

export interface HandshakePayload {
  ephemeralPublicKey: string; // Base64
  encryptedVaultKey?: AesEncryptedPayload;
  encapsulation?: HybridEncapsulationCiphertext;
}
