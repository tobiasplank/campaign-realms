/** A section that is stored twice within a second waits instead of losing the second change */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateSigningKeypair, serializeSigningPrivateKeys } from '../../crypto/signing';
import type { Identity } from '../../crypto/identity';

const answers = vi.hoisted(() => ({ statuses: [] as number[], bodies: [] as string[] }));
vi.mock('../../api/request', async (original) => ({
  ...(await original<object>()),
  apiFetch: async (_url: string, init: RequestInit) => {
    answers.bodies.push(String(init.body));
    const status = answers.statuses.shift() ?? 200;
    return new Response(JSON.stringify(status === 200 ? { success: true, logId: null } : { success: false, error: 'refused' }), { status, headers: { 'Content-Type': 'application/json' } });
  },
}));
const { storeSection, CharacterApiError } = await import('../client');

const card = { version: 1 as const, name: 'Brom', portrait: null, classLabel: 'Fighter 1', speciesLabel: 'Human', level: 1 };
const store = () =>
  storeSection('01890a5d-ac96-774b-bcce-b302099a8057', 'card', card, { key: new Uint8Array(32), keyVersion: 1, revision: 1 }, { signingKeys: serializeSigningPrivateKeys(generateSigningKeypair()) } as unknown as Identity);

beforeEach(() => {
  answers.bodies = [];
  const real = setTimeout;
  vi.stubGlobal('setTimeout', (run: () => void) => real(run, 0));
});
afterEach(() => vi.unstubAllGlobals());

it('sends the same section again when it came too soon', async () => {
  answers.statuses = [429, 429, 200];
  expect((await store()).handle.revision).toBe(2);
  expect(answers.bodies).toHaveLength(3);
  expect(new Set(answers.bodies).size).toBe(1);
});

it('gives up after three tries, and at once for any other refusal', async () => {
  answers.statuses = [429, 429, 429];
  await expect(store()).rejects.toMatchObject({ status: 429 });
  expect(answers.bodies).toHaveLength(3);
  answers.bodies = [];
  answers.statuses = [409];
  await expect(store()).rejects.toBeInstanceOf(CharacterApiError);
  expect(answers.bodies).toHaveLength(1);
});
