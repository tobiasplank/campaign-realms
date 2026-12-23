/**
 * The Argon2id calculation itself, for the page and for `kdf.worker.ts`.
 * Which method a vault uses and what a failure means stands in
 * `vaultKdf.ts`.
 */
import { argon2id } from 'hash-wasm';

export interface Argon2Input {
  password: string;
  salt: Uint8Array;
  iterations: number;
  memorySizeKb: number;
}

export const ARGON2_KEY_BYTES = 32;

export const argon2Key = ({ password, salt, iterations, memorySizeKb }: Argon2Input): Promise<Uint8Array> =>
  argon2id({ password, salt, iterations, memorySize: memorySizeKb, hashLength: ARGON2_KEY_BYTES, parallelism: 1, outputType: 'binary' });
