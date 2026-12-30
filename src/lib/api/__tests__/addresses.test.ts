/**
 * Addresses of our API never carry a name from encrypted content ([SEC-1]):
 * the server would read what a text mentions or a shop sells. Every value
 * put into an address is an id or a fixed word; a new one fails here until
 * somebody has looked at where it comes from.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../../../..');

const sources = readdirSync(join(ROOT, 'src'), { recursive: true, withFileTypes: true })
  .filter((file) => file.isFile() && /\.(ts|tsx|astro)$/.test(file.name))
  .map((file) => relative(ROOT, join(file.parentPath, file.name)))
  // Server code reads addresses, it does not send them
  .filter((path) => !path.includes('__tests__') && !path.startsWith('src/pages/api/'))
  .map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));

/** Ids, storage paths made of ids, and words from fixed lists of the code */
const ALLOWED = [
  /(^|\.)(\w+Ids?|id|publicId)$/,
  /(^|\.)\w*[pP]ath$/,
  /^\w*BUCKET$|^bucket$/,
  /^(presence|type|view|provider|section|part|locale|version|pack)$/,
  // Query strings built elsewhere from ids and fixed words
  /^params$/,
  // Where to go after signing in, one of our own pages
  /^redirect$/,
];

/** Picks from public lists of the SRD: nothing encrypted says which entry */
const PUBLIC_PICKS: Record<string, readonly string[]> = {
  'src/lib/srd/client.ts': ['kind', 'slug'],
  'src/lib/srd/picturePacks.ts': ['kind'],
  'src/lib/admin/srdIndex.ts': ['kind', 'slug'],
  'src/components/admin/SrdEntryEditor.tsx': ['kind', 'slug'],
};
/** Counters of a stored row, which the server keeps itself */
const COUNTERS: Record<string, readonly string[]> = {
  'src/components/play/newestPlayState.ts': ['keyVersion', 'revision'],
};

const valuesOf = (text: string) =>
  [...text.matchAll(/`\/api\/[^`]*/g)].flatMap(([address]) =>
    [...address.matchAll(/\$\{([^}]*)\}?/g)].map(([, value]) => value.replace(/^encodeURIComponent\((.*)\)$/, '$1').replace(/ \? $/, '')),
  );

it('puts only ids and fixed words into addresses of the API', () => {
  const found = sources.flatMap(({ path, text }) => valuesOf(text).map((value) => ({ path, value })));
  expect(found.length).toBeGreaterThan(50);
  expect(found.filter(({ path, value }) => !PUBLIC_PICKS[path]?.includes(value) && !COUNTERS[path]?.includes(value) && !ALLOWED.some((pattern) => pattern.test(value)))).toEqual([]);
});

it('asks the server for a single SRD entry only where an admin edits the public rules', () => {
  const callers = sources.filter(({ path, text }) => path !== 'src/lib/srd/client.ts' && /\bfetchSrdEntry\b/.test(text.replace(/\/\*[\s\S]*?\*\//g, '')));
  // Everything else goes through srdEntry (lib/srd/entries.ts)
  expect(callers.map(({ path }) => path).sort()).toEqual(['src/components/content/wizard/SrdMechanicsFields.tsx']);
});
