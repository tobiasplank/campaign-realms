/**
 * Comprehensive Verification Script for Plan 005 E2EE & Recovery Architecture
 */

import {
  createNewIdentityVault,
  unlockVaultWithPassword,
  unlockVaultWithRecoverySeed,
  reencryptPasswordVault,
} from '../src/lib/crypto/vault';
import {
  generateHybridKeypair,
  serializePublicKeys,
  serializePrivateKeys,
  encapsulateHybrid,
  decapsulateHybrid,
} from '../src/lib/crypto/hybridKem';
import {
  encryptAesGcm,
  decryptAesGcm,
  decryptAesGcmUtf8,
  generateRawAesKey,
} from '../src/lib/crypto/aes';
import {
  generateRecoveryMnemonic,
  verifyRecoveryMnemonic,
  deriveVaultKeyFromMnemonic,
} from '../src/lib/crypto/recoverySeed';
import {
  splitSecretIntoShards,
  combineShardsToSecret,
  encryptShardForTrustee,
  decryptShardByTrustee,
  calculateCampaignThreshold,
  MIN_SOCIAL_RECOVERY_PARTICIPANTS,
} from '../src/lib/crypto/shamir';
import {
  createCampaignKeyHierarchy,
  encryptCampaignMessage,
  decryptCampaignMessage,
  encryptCampaignSecret,
  decryptCampaignSecret,
  encapsulateKeyForMember,
  decapsulateKeyForMember,
} from '../src/lib/crypto/campaignCrypto';
import { cryptoMemoryStore } from '../src/lib/crypto/memoryStore';

async function runTests() {
  console.log('=== STARTING PLAN 005 E2EE VERIFICATION ===\n');

  // Test 1: AES-256-GCM Symmetrical Encryption
  console.log('1. Testing AES-256-GCM hardware-accelerated encryption...');
  const testKey = generateRawAesKey();
  const testMessage = 'Hello High Fantasy World! Secret Roll: d20=20 (Critical Hit)';
  const aesPayload = await encryptAesGcm(testKey, testMessage);
  const decryptedAes = await decryptAesGcmUtf8(testKey, aesPayload);
  if (decryptedAes !== testMessage) {
    throw new Error(`AES-256-GCM roundtrip failed! Expected "${testMessage}", got "${decryptedAes}"`);
  }
  console.log('[ok] AES-256-GCM roundtrip verified successfully.');

  // Test 2: Hybrid Post-Quantum KEM (X25519 + ML-KEM-768)
  console.log('\n2. Testing Hybrid KEM (ML-KEM-768 + X25519)...');
  const aliceKeypair = generateHybridKeypair();
  const alicePublic = serializePublicKeys(aliceKeypair);
  const alicePrivate = serializePrivateKeys(aliceKeypair);

  const bobEncapsulation = await encapsulateHybrid(alicePublic);
  const aliceDecapsulatedSecret = await decapsulateHybrid(alicePrivate, bobEncapsulation.encapsulation);

  if (bobEncapsulation.sharedSecret.length !== 32) {
    throw new Error('Shared secret length is not 32 bytes!');
  }
  const areEqual = bobEncapsulation.sharedSecret.every((val, i) => val === aliceDecapsulatedSecret[i]);
  if (!areEqual) {
    throw new Error('Hybrid KEM decapsulation failed! Secrets do not match.');
  }
  console.log('[ok] Hybrid KEM (ML-KEM-768 + X25519) encapsulation & decapsulation verified successfully.');

  // Test 3: BIP-39 Recovery Seed
  console.log('\n3. Testing BIP-39 Recovery Seed Generation & Validation...');
  const mnemonic = generateRecoveryMnemonic(128);
  const words = mnemonic.split(' ');
  if (words.length !== 12) {
    throw new Error(`Expected 12 words, got ${words.length}`);
  }
  if (!verifyRecoveryMnemonic(mnemonic)) {
    throw new Error('Generated mnemonic failed verification!');
  }
  const recoveryVaultKey = await deriveVaultKeyFromMnemonic(mnemonic);
  if (recoveryVaultKey.length !== 32) {
    throw new Error('Derived recovery key is not 32 bytes!');
  }
  console.log(`[ok] BIP-39 12-word mnemonic valid ("${words.slice(0, 3).join(' ')} ...").`);

  // Test 4: Identity Key Vault Lifecycle (Password + Recovery Seed unlock + Re-encryption)
  console.log('\n4. Testing Identity Key Vault Lifecycle...');
  const userPassword = 'MySecretPassword123!';
  const bundle = await createNewIdentityVault(userPassword, 2);

  // Unlock with password
  cryptoMemoryStore.lock();
  const unlockedWithPw = await unlockVaultWithPassword(
    'user-uuid-1',
    userPassword,
    bundle.passwordVault,
    bundle.publicKeys
  );
  if (unlockedWithPw.x25519PrivateKey !== serializePrivateKeys(bundle.hybridKeypair).x25519PrivateKey) {
    throw new Error('Vault unlock with password produced mismatched private key!');
  }
  console.log('[ok] Identity Vault unlocked with password successfully.');

  // Unlock with recovery seed
  cryptoMemoryStore.lock();
  const unlockedWithMnemonic = await unlockVaultWithRecoverySeed(
    'user-uuid-1',
    bundle.recoveryVault.mnemonic,
    bundle.recoveryVault,
    bundle.publicKeys
  );
  if (unlockedWithMnemonic.x25519PrivateKey !== serializePrivateKeys(bundle.hybridKeypair).x25519PrivateKey) {
    throw new Error('Vault unlock with recovery seed produced mismatched private key!');
  }
  console.log('[ok] Identity Vault unlocked with 12-word recovery seed successfully.');

  // Re-encrypt on password change
  const newPassword = 'NewSuperStrongPassword456!';
  const updatedVault = await reencryptPasswordVault(newPassword, unlockedWithMnemonic, 2);
  cryptoMemoryStore.lock();
  const unlockedWithNewPw = await unlockVaultWithPassword(
    'user-uuid-1',
    newPassword,
    updatedVault,
    bundle.publicKeys
  );
  if (unlockedWithNewPw.x25519PrivateKey !== serializePrivateKeys(bundle.hybridKeypair).x25519PrivateKey) {
    throw new Error('Re-encrypted vault unlock failed!');
  }
  console.log('[ok] Identity Vault re-encrypted on password change successfully.');

  // Test 5: Campaign-Granular Social Recovery & Dynamic Threshold
  console.log('\n5. Testing Campaign Dynamic Threshold Calculation & Shamir Secret Sharing...');

  // Test threshold calculations
  const t2 = calculateCampaignThreshold(2);
  const t3 = calculateCampaignThreshold(3);
  const t4 = calculateCampaignThreshold(4);
  const t5 = calculateCampaignThreshold(5);
  const t6 = calculateCampaignThreshold(6);
  const t7 = calculateCampaignThreshold(7);

  if (t2.isEligible || t3.isEligible) {
    throw new Error('Campaign with < 4 participants should not be eligible for social recovery!');
  }
  if (!t4.isEligible || t4.totalTrusteesN !== 3 || t4.thresholdK !== 2) {
    throw new Error(`4-person campaign threshold mismatch: expected 2 of 3, got ${t4.thresholdK} of ${t4.totalTrusteesN}`);
  }
  if (!t5.isEligible || t5.totalTrusteesN !== 4 || t5.thresholdK !== 3) {
    throw new Error(`5-person campaign threshold mismatch: expected 3 of 4, got ${t5.thresholdK} of ${t5.totalTrusteesN}`);
  }
  if (!t6.isEligible || t6.totalTrusteesN !== 5 || t6.thresholdK !== 3) {
    throw new Error(`6-person campaign threshold mismatch: expected 3 of 5, got ${t6.thresholdK} of ${t6.totalTrusteesN}`);
  }
  if (!t7.isEligible || t7.totalTrusteesN !== 6 || t7.thresholdK !== 4) {
    throw new Error(`7-person campaign threshold mismatch: expected 4 of 6, got ${t7.thresholdK} of ${t7.totalTrusteesN}`);
  }
  console.log('[ok] Dynamic campaign threshold (60% majority, min 4 participants) verified across all party sizes (2-7).');

  // Test dynamic 2-of-3 Shamir split for 4-person campaign
  const secret4 = crypto.getRandomValues(new Uint8Array(32));
  const shards4 = await splitSecretIntoShards(secret4, t4.totalTrusteesN, t4.thresholdK);
  if (shards4.length !== 3) {
    throw new Error(`Expected 3 shards for 4-person campaign, got ${shards4.length}`);
  }
  const recovered4 = await combineShardsToSecret([shards4[0], shards4[2]]);
  if (!secret4.every((val, i) => val === recovered4[i])) {
    throw new Error('Shamir 2-of-3 reconstruction failed!');
  }
  console.log('[ok] Shamir 2-of-3 reconstruction (4-person campaign) verified successfully.');

  const originalRecoverySecret = crypto.getRandomValues(new Uint8Array(32));
  const shards = await splitSecretIntoShards(originalRecoverySecret, 5, 3);
  if (shards.length !== 5) {
    throw new Error(`Expected 5 shards, got ${shards.length}`);
  }

  // Combine 3 shards
  const recoveredFrom3 = await combineShardsToSecret([shards[0], shards[2], shards[4]]);
  const shardsMatch = originalRecoverySecret.every((val, i) => val === recoveredFrom3[i]);
  if (!shardsMatch) {
    throw new Error('Shamir reconstruction from 3 shards failed!');
  }
  console.log('[ok] Shamir Secret Sharing reconstructed successfully from threshold (3 of 5).');

  // Trustee encryption
  const trusteeKeypair = generateHybridKeypair();
  const trusteePublic = serializePublicKeys(trusteeKeypair);
  const trusteePrivate = serializePrivateKeys(trusteeKeypair);

  const encryptedShardForTrustee = await encryptShardForTrustee(shards[0], trusteePublic);
  const decryptedShardByTrustee = await decryptShardByTrustee(
    trusteePrivate,
    encryptedShardForTrustee.encryptedShardPayload,
    encryptedShardForTrustee.encapsulation
  );
  const shardMatches = shards[0].every((val, i) => val === decryptedShardByTrustee[i]);
  if (!shardMatches) {
    throw new Error('Trustee shard encryption/decryption failed!');
  }
  console.log('[ok] Trustee shard hybrid encryption & decryption verified.');

  // Test 6: Campaign Key Hierarchy & Encapsulation
  console.log('\n6. Testing Campaign Master Keys & E2EE Messages/Secrets...');
  const { campaignKey, dmSplitKey } = createCampaignKeyHierarchy();

  // Encrypt campaign chat message
  const chatMsg = { sender: 'Thorin', text: 'I attack the dragon with my warhammer!', roll: 19 };
  const encryptedChat = await encryptCampaignMessage(campaignKey, chatMsg);
  const decryptedChat = await decryptCampaignMessage<typeof chatMsg>(
    campaignKey,
    encryptedChat.ciphertext,
    encryptedChat.iv
  );
  if (decryptedChat.text !== chatMsg.text || decryptedChat.roll !== 19) {
    throw new Error('Campaign chat encryption/decryption failed!');
  }
  console.log('[ok] Campaign E2EE chat message encrypted and decrypted.');

  // Encrypt DM-only secret
  const dmSecret = { encounter: 'Adult Red Dragon', hp: 256, trap: 'Falling boulders' };
  const encryptedSecret = await encryptCampaignSecret(dmSplitKey, dmSecret);
  const decryptedSecret = await decryptCampaignSecret<typeof dmSecret>(
    dmSplitKey,
    encryptedSecret.ciphertext,
    encryptedSecret.iv
  );
  if (decryptedSecret.hp !== 256 || decryptedSecret.trap !== 'Falling boulders') {
    throw new Error('DM Secret encryption/decryption failed!');
  }
  console.log('[ok] DM-Only E2EE secret encrypted and decrypted.');

  // Key encapsulation for member
  const memberKeypair = generateHybridKeypair();
  const memberPublic = serializePublicKeys(memberKeypair);
  const memberPrivate = serializePrivateKeys(memberKeypair);

  const distributedKeyPkg = await encapsulateKeyForMember(campaignKey, memberPublic);
  const unwrappedCampaignKey = await decapsulateKeyForMember(memberPrivate, distributedKeyPkg);

  const canDecryptWithUnwrapped = await decryptCampaignMessage<typeof chatMsg>(
    unwrappedCampaignKey,
    encryptedChat.ciphertext,
    encryptedChat.iv
  );
  if (canDecryptWithUnwrapped.text !== chatMsg.text) {
    throw new Error('Member could not decrypt campaign chat with unwrapped key!');
  }
  console.log('[ok] Campaign Key distribution and member decapsulation verified.');

  console.log('\n=== ALL PLAN 005 CRYPTO TESTS PASSED SUCCESSFULLY! ===');
}

runTests().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
