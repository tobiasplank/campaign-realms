/** Entries are found in the rules files: no address names one, a missing entry differs from a failed load */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ContentKind } from '../content';
import { srdEntry } from '../entries';

const asked: string[] = [];
let online = true;
let version = 0;

const FILES: Record<string, object> = {
  items: { sources: [{ kind: 'item', slug: 'rope', name: { en: 'Rope' }, description: { en: 'Long.' }, data: { weight: 5 }, modified: true }] },
  options: { sources: [{ kind: 'spell', slug: 'light', name: { en: 'Light' }, data: { level: 0 } }, { kind: 'feat', slug: 'alert', name: { en: 'Alert' }, data: {} }] },
  monsters: { monsters: [{ kind: 'monster', slug: 'wolf', name: { en: 'Wolf' }, description: { en: '' }, data: { ac: 12 } }] },
};

beforeEach(() => {
  asked.length = 0;
  online = true;
  version++;
  // Later than the last address holds
  vi.spyOn(Date, 'now').mockReturnValue(version * 120_000);
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    if (!online) throw new TypeError('offline');
    const part = /part=(\w+)/.exec(url)?.[1];
    return Response.json({ success: true, ...(part ? { files: [`/api/srd/rules/${part}?lang=en&v=${version}`] } : FILES[/rules\/(\w+)/.exec(url)?.[1] ?? '']) });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PLACES: [ContentKind, string, string][] = [
  ['item', 'rope', 'items'],
  ['spell', 'light', 'options'],
  ['feat', 'alert', 'options'],
  ['monster', 'wolf', 'monsters'],
];

it.each(PLACES)('finds a %s without naming it to the server', async (kind, slug, part) => {
  expect(await srdEntry(kind, slug)).toMatchObject({ kind, slug });
  expect(asked).toEqual([`/api/srd/rules?part=${part}`, `/api/srd/rules/${part}?lang=en&v=${version}`]);
});

it('keeps the text, the values and the note of an adapted entry', async () => {
  expect(await srdEntry('item', 'rope')).toEqual({ kind: 'item', slug: 'rope', name: { en: 'Rope' }, description: { en: 'Long.' }, data: { weight: 5 }, modified: true });
});

it('answers null for an entry of another kind or none, and loads the file once', async () => {
  expect(await srdEntry('spell', 'alert')).toBeNull();
  expect(await srdEntry('spell', 'nothing')).toBeNull();
  expect(asked).toHaveLength(2);
});

it('asks for the current address again after a minute', async () => {
  await srdEntry('item', 'rope');
  vi.spyOn(Date, 'now').mockReturnValue(version * 120_000 + 60_000);
  await srdEntry('item', 'rope');
  expect(asked.filter((url) => url.includes('?part='))).toHaveLength(2);
  expect(asked.filter((url) => url.includes('/rules/'))).toHaveLength(1);
});

it('throws when the file does not load, and asks again afterwards', async () => {
  online = false;
  await expect(srdEntry('item', 'rope')).rejects.toThrow();
  online = true;
  expect(await srdEntry('item', 'rope')).not.toBeNull();
});

it('takes a file without any entry of the kind for not loaded', async () => {
  const kept = FILES.items;
  FILES.items = { sources: [] };
  await expect(srdEntry('item', 'rope')).rejects.toThrow();
  await expect(srdEntry('species', 'elf')).rejects.toThrow();
  FILES.items = kept;
});
