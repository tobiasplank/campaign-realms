/**
 * Wire parsers of public keys in API responses (audit fix plan WP-21,
 * F-A5-11): the keys other members wrap for and verify signatures with.
 * Formats are checked by the crypto code that uses them; here only the
 * shape, so a broken answer fails before anything is wrapped or verified.
 */
import { int, obj, str, type Parser } from '../api/wire';
import type { HybridPublicKeys, SigningPublicKeys } from './types';

export const signingKeysWire: Parser<SigningPublicKeys> = obj({ ed25519PublicKey: str, mldsaPublicKey: str });

export const hybridKeysWire: Parser<HybridPublicKeys> = obj(
  { x25519PublicKey: str, mlkemPublicKey: str },
  { ed25519PublicKey: str, mldsaPublicKey: str, keyVersion: int },
);
