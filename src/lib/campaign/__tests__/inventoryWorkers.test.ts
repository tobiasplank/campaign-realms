/** Opening entries beside the page, and on the page when workers fail (package S5) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../../crypto/hybridKem';
import { sealInventoryChange, wrapInventoryKeyFor } from '../../crypto/inventory';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { openBatchWire } from '../inventoryBatch';
import { openTask, parseOpenResults, type OpenTask } from '../inventoryOpen';

const reader = generateHybridKeypair();
const signer = generateSigningKeypair();
const privateKeys = { ...serializePrivateKeys(reader), ...serializeSigningPrivateKeys(signer) };

async function task(value: unknown): Promise<OpenTask> {
  const ctx = { campaignId: 'campaign', holder: 'holder' };
  const key = generateRawAesKey();
  return {
    ctx,
    recipient: 'owner',
    keyVersion: 1,
    wrappedKey: await wrapInventoryKeyFor(key, ctx, 'owner', 1, serializePublicKeys(reader)),
    sealed: await sealInventoryChange(key, ctx, value, serializeSigningPrivateKeys(signer)),
    author: serializeSigningPublicKeys(signer),
  };
}

/** Answers like inventory.worker.ts; `breakAt` makes its n-th message fail */
function fakeWorker(breakAt = Infinity) {
  const seen: unknown[] = [];
  class FakeWorker {
    static ended = 0;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(message: { id: number; body: unknown }) {
      seen.push(message.body);
      if (seen.length >= breakAt) {
        setTimeout(() => this.onerror?.());
        return;
      }
      const batch = openBatchWire(structuredClone(message.body));
      void Promise.all(batch.tasks.map((item) => openTask(item, batch.privateKeys))).then((body) => this.onmessage?.({ data: { id: message.id, body } }));
    }
    terminate() {
      FakeWorker.ended += 1;
    }
  }
  vi.stubGlobal('Worker', FakeWorker);
  return { seen, FakeWorker };
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('openTasks', () => {
  it('opens many entries in workers and keeps their order', async () => {
    const { seen } = fakeWorker();
    const { openTasks } = await import('../inventoryWorkers');
    const tasks = await Promise.all(Array.from({ length: 45 }, (_, index) => task(index)));
    expect(await openTasks(tasks, privateKeys)).toEqual(tasks.map((_, index) => ({ ok: true, value: index })));
    expect(seen).toHaveLength(3);
    // The signing keys never leave the page
    expect(JSON.stringify(seen)).not.toContain(privateKeys.ed25519PrivateKey);
  });

  it('opens the rest on the page when a worker breaks', async () => {
    fakeWorker(2);
    const { openTasks } = await import('../inventoryWorkers');
    const tasks = await Promise.all(Array.from({ length: 45 }, (_, index) => task(index)));
    expect(await openTasks(tasks, privateKeys)).toEqual(tasks.map((_, index) => ({ ok: true, value: index })));
  });

  it('starts no worker for a few entries', async () => {
    const { seen } = fakeWorker();
    const { openTasks } = await import('../inventoryWorkers');
    expect(await openTasks([await task('one')], privateKeys)).toEqual([{ ok: true, value: 'one' }]);
    expect(seen).toHaveLength(0);
  });

  it('ends the workers with the keys', async () => {
    const { FakeWorker } = fakeWorker();
    const { openTasks } = await import('../inventoryWorkers');
    const { dropAllShared } = await import('../../api/shared');
    await openTasks(await Promise.all([1, 2, 3].map(task)), privateKeys);
    dropAllShared();
    expect(FakeWorker.ended).toBe(1);
  });
});

describe('openTask', () => {
  it('names what is wrong with an entry', async () => {
    const good = await task('x');
    const other = await task('y');
    expect(await openTask({ ...good, wrappedKey: 'AAAA' }, privateKeys)).toEqual({ ok: false, problem: 'wrap' });
    expect(await openTask({ ...good, wrappedKey: other.wrappedKey }, privateKeys)).toEqual({ ok: false, problem: 'decrypt-failed' });
    expect(await openTask({ ...good, author: serializeSigningPublicKeys(generateSigningKeypair()) }, privateKeys)).toEqual({ ok: false, problem: 'signature-invalid' });
  });
});

describe('parseOpenResults', () => {
  it('takes only a whole answer', () => {
    expect(parseOpenResults([{ ok: true, value: 1 }, { ok: false, problem: 'wrap' }], 2)).toEqual([{ ok: true, value: 1 }, { ok: false, problem: 'wrap' }]);
    expect(parseOpenResults([{ ok: true, value: 1 }], 2)).toBeNull();
    expect(parseOpenResults([{ value: 1 }], 1)).toBeNull();
    expect(parseOpenResults(null, 0)).toBeNull();
  });
});
