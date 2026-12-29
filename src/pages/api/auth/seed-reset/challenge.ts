/**
 * Step 1 of the login password reset with the recovery seed (see
 * src/lib/auth/seedReset.ts): hands out the seed vault and a secret
 * encapsulated to the account's public KEM keys. Unknown identifiers get a
 * stable decoy, so the answer does not reveal whether an account exists.
 *
 * POST /api/auth/seed-reset/challenge { identifier }
 */
import type { APIRoute } from 'astro';
import { randomBytes, randomUUID } from 'node:crypto';
import { json, readJsonOrNull } from '../../../../lib/http';
import { createSupabaseServiceClient, getServiceRoleKey } from '../../../../lib/supabase';
import {
  createSeedSecret,
  decoyAccount,
  normalizeIdentifier,
  SEED_CHALLENGE_TTL_MS,
  SEED_CHALLENGES_PER_HOUR,
  sha256Hex,
  type SeedChallengeResponse,
  type SeedRecoveryVault,
} from '../../../../lib/auth/seedReset';
import type { HybridPublicKeys } from '../../../../lib/crypto/types';
import { errorCode } from '../../../../lib/api/errors';

const HOUR_MS = 60 * 60 * 1000;

/** Logs what got no answer and asks to try again later */
function tryLater(what: string, error: unknown): Response {
  console.error(`[auth] Seed reset, ${what} failed:`, errorCode(error));
  return json({ error: 'tryLater' }, 503);
}

export const POST: APIRoute = async ({ request }) => {
  const body = ((await readJsonOrNull(request)) ?? {}) as { identifier?: unknown };
  // Counted and looked up in one spelling, or the database would fold letters its own way
  const identifier = typeof body.identifier === 'string' ? normalizeIdentifier(body.identifier) : '';
  if (!identifier || identifier.length > 320) return json({ error: 'missingFields' }, 400);

  const service = createSupabaseServiceClient();
  const serverSecret = getServiceRoleKey();
  if (!service || !serverSecret) return tryLater('service client', null);

  const now = Date.now();
  const identifierHash = sha256Hex(`seed-reset\0${identifier}`);
  await service.from('password_seed_challenges').delete().lt('expires_at', new Date(now - 24 * HOUR_MS).toISOString());
  const { count, error: countError } = await service
    .from('password_seed_challenges')
    .select('id', { count: 'exact', head: true })
    .eq('identifier_hash', identifierHash)
    .gte('created_at', new Date(now - HOUR_MS).toISOString());
  if (countError) return tryLater('count', countError);
  if ((count ?? 0) >= SEED_CHALLENGES_PER_HOUR) return json({ error: 'rateLimited' }, 429);

  let account: { userId: string; vault: SeedRecoveryVault; publicKeys: HybridPublicKeys } | null = null;
  const { data: match, error: matchError } = await service.rpc('find_user_by_identifier', { p_identifier: identifier }).maybeSingle();
  if (matchError) return tryLater('account', matchError);
  // Also asked for an unknown identifier, so a missing answer never tells whether the account exists
  const accountId = match?.id ?? randomUUID();
  const [{ data: profile, error: profileError }, { data: vault, error: vaultError }] = await Promise.all([
    service.from('profiles').select('public_key_x25519, public_key_mlkem').eq('id', accountId).maybeSingle(),
    service
      .from('user_key_vaults')
      .select('encrypted_private_key, kdf_salt')
      .eq('user_id', accountId)
      .eq('vault_type', 'recovery_seed')
      .maybeSingle(),
  ]);
  if (profileError || vaultError) return tryLater('vault', profileError ?? vaultError);
  if (match && profile?.public_key_x25519 && profile.public_key_mlkem && vault) {
    account = {
      userId: match.id,
      vault: { encryptedPrivateKey: vault.encrypted_private_key, kdfSalt: vault.kdf_salt },
      publicKeys: { x25519PublicKey: profile.public_key_x25519, mlkemPublicKey: profile.public_key_mlkem },
    };
  }

  const target = account ?? (await decoyAccount(serverSecret, identifier));
  const { secretHash, encapsulation } = await createSeedSecret(target.publicKeys);
  const { data: challenge, error } = await service
    .from('password_seed_challenges')
    .insert({
      user_id: account?.userId ?? null,
      identifier_hash: identifierHash,
      // A decoy can never be answered
      secret_hash: account ? secretHash : sha256Hex(randomBytes(32)),
      expires_at: new Date(now + SEED_CHALLENGE_TTL_MS).toISOString(),
    })
    .select('id')
    .single();
  if (error || !challenge) {
    return tryLater('challenge', error);
  }

  const response: SeedChallengeResponse = { challengeId: challenge.id, userId: target.userId, vault: target.vault, encapsulation };
  return json(response);
};
