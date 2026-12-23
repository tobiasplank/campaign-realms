/**
 * The Argon2id calculation itself, for the page and for `kdf.worker.ts`.
 * Which method a vault uses and what a failure means stands in
 * `vaultKdf.ts`.
 */
import { argon2id } from 'hash-wasm';
import { ARGON2_KEY_BYTES } from './kdf';

export interface Argon2Input {
  password: string;
  salt: Uint8Array;
  iterations: number;
  memorySizeKb: number;
}

export const argon2Key = ({ password, salt, iterations, memorySizeKb }: Argon2Input): Promise<Uint8Array> =>
  argon2id({ password, salt, iterations, memorySize: memorySizeKb, hashLength: ARGON2_KEY_BYTES, parallelism: 1, outputType: 'binary' });
