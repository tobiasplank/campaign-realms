/** Vault keys beside the page (package S5, A2-P-9): the same key with and without a worker, never one of another method */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { argon2Key } from '../argon2';

const salt = new Uint8Array(16).fill(7);
const input = { password: 'a password', salt, iterations: 1, memorySizeKb: 64 };

function stubWorker(answer: () => Promise<unknown>) {
  const state = { started: 0, ended: 0 };
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      constructor() {
        state.started += 1;
      }
      postMessage({ id }: { id: number }) {
        void answer().then((body) => this.onmessage?.({ data: { id, body } }));
      }
      terminate() {
        state.ended += 1;
      }
    },
  );
  return state;
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

const derive = async () => (await import('../vaultKdf')).deriveVaultKeyArgon2id(input.password, salt, 1, 64);

it('takes the key of the worker and ends it', async () => {
  const key = await argon2Key(input);
  const state = stubWorker(async () => key);
  expect(await derive()).toEqual(key);
  expect(state).toEqual({ started: 1, ended: 1 });
});

it('works the key out on the page when the worker gives none', async () => {
  stubWorker(async () => null);
  expect(await derive()).toEqual(await argon2Key(input));
});

it('needs no worker', async () => {
  vi.stubGlobal('Worker', undefined);
  expect(await derive()).toEqual(await argon2Key(input));
});

it('keeps the worker while another key is worked out', async () => {
  const key = await argon2Key(input);
  const state = stubWorker(() => new Promise((resolve) => setTimeout(() => resolve(key), 5)));
  const { deriveVaultKeyArgon2id } = await import('../vaultKdf');
  await Promise.all([deriveVaultKeyArgon2id('a', salt, 1, 64), deriveVaultKeyArgon2id('b', salt, 1, 64)]);
  expect(state).toEqual({ started: 1, ended: 1 });
});

it('does not blame the device for an empty password', async () => {
  const state = stubWorker(async () => null);
  const { deriveVaultKeyArgon2id, KdfUnavailableError } = await import('../vaultKdf');
  const failure: unknown = await deriveVaultKeyArgon2id('', salt, 1, 64).catch((err: unknown) => err);
  expect(failure).toBeInstanceOf(Error);
  expect(failure).not.toBeInstanceOf(KdfUnavailableError);
  expect(state.started).toBe(0);
});
