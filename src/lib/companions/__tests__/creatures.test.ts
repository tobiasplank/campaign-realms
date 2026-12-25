/** Stat blocks come from one file per page; a failure is told, never taken for a missing monster */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const srd: unknown = JSON.parse(readFileSync('src/data/srd/5.2.1/monsters.json', 'utf8'));
const wolf = (srd as { slug: string; name: object; data: object }[]).find((entry) => entry.slug === 'wolf');
const FILE = '/api/srd/rules/monsters?lang=en&v=a';
const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const send = vi.fn<typeof fetch>();
const asked = () => send.mock.calls.map(([url]) => String(url));

beforeEach(() => {
  vi.resetModules();
  send.mockReset().mockImplementation(async (url) =>
    String(url) === FILE ? answer({ success: true, monsters: [{ kind: 'monster', slug: 'wolf', name: wolf?.name, description: { en: 'A wolf' }, data: wolf?.data, modified: true }] }) : answer({ success: true, files: [FILE] }),
  );
  vi.stubGlobal('fetch', send);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllGlobals());

it('asks once for every monster', async () => {
  const { loadStatBlock, nameStatBlocks } = await import('../creatures');
  nameStatBlocks(FILE);
  const [first, second] = await Promise.all([loadStatBlock('wolf'), loadStatBlock('no-such-monster')]);
  expect(first).toMatchObject({ slug: 'wolf', modified: true, data: { creatureType: 'beast' } });
  expect(second).toBeNull();
  await loadStatBlock('wolf');
  expect(asked()).toEqual([FILE]);
});

it('asks for the address where the page names none', async () => {
  const { loadStatBlock } = await import('../creatures');
  expect((await loadStatBlock('wolf'))?.slug).toBe('wolf');
  expect(asked()).toEqual(['/api/srd/rules?part=monsters', FILE]);
});

it('says that the file is missing and asks again', async () => {
  const { loadStatBlock, nameStatBlocks, StatBlocksError } = await import('../creatures');
  nameStatBlocks(FILE);
  send.mockImplementationOnce(async () => answer({ success: false }, 500));
  await expect(loadStatBlock('wolf')).rejects.toBeInstanceOf(StatBlocksError);
  expect((await loadStatBlock('wolf'))?.slug).toBe('wolf');
  expect(asked()).toEqual([FILE, FILE]);
});

it('takes XP and pictures from beside the list', async () => {
  const entry = (slug: string, challengeRating: number) => ({ slug, name: { en: slug }, challengeRating, creatureType: 'beast' });
  const image = { path: 'spell/fireball/01a2a8db-3345-7635-9c8a-c057f77b77e5.webp', width: 512, height: 512 };
  send.mockImplementation(async () => answer({ success: true, monsters: [entry('wolf', 0.25), entry('frog', 0)], xp: { frog: 0 }, images: { wolf: image } }));
  const { loadOpponentXp } = await import('../../encounters/opponents');
  const { findMonster } = await import('../creatures');
  expect(await loadOpponentXp(['srd:wolf', 'srd:frog', 'srd:none', 'creature:c'], new Map([['c', { xp: 700 }]]))).toEqual(new Map([['srd:wolf', { xp: 50 }], ['srd:frog', { xp: 0 }], ['creature:c', { xp: 700 }]]));
  expect((await findMonster('wolf'))?.image).toMatchObject(image);
  expect(asked()).toEqual(['/api/srd/monsters']);
});
