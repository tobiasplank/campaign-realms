/**
 * One SRD entry for the browser without telling the server which: a name in
 * an address says what an encrypted text mentions ([SEC-1]). So the whole
 * part comes from the rules files the browser keeps (rulesFiles.ts) and the
 * entry is found here. The file loads when it is first needed; its address
 * holds for a minute, so a page open for days sees admin changes.
 * `fetchSrdEntry` (client.ts) stays for the admin area only.
 */
import { fetchWire } from '../api/client';
import { arr, looseObject, str } from '../api/wire';
import type { SrdEntryResponse } from './client';
import { isSrdData, type ContentKind } from './content';
import { parseSrdImage } from './overrides';
import { readMonsters, readRulesSources, type RulesPart } from './rulesFiles';

const addressAnswer = looseObject({ files: arr(str) });

const partOf = (kind: ContentKind): RulesPart => (kind === 'monster' ? 'monsters' : kind === 'item' ? 'items' : 'options');

/** How long an address is used before the server is asked for the current one */
const ADDRESS_MS = 60_000;
const addresses = new Map<RulesPart, { at: number; files: Promise<string[]> }>();

function addressOf(part: RulesPart): Promise<string[]> {
  const known = addresses.get(part);
  if (known && Date.now() - known.at < ADDRESS_MS) return known.files;
  const entry = { at: Date.now(), files: fetchWire(`/api/srd/rules?part=${part}`, undefined, addressAnswer, (status) => new Error(`HTTP ${status}`)).then(({ files }) => files) };
  addresses.set(part, entry);
  entry.files.catch(() => addresses.get(part) === entry && addresses.delete(part));
  return entry.files;
}

/**
 * Every SRD entry of a kind by slug; throws when the file can't be loaded,
 * asking again tries again. A file without any entry of the kind counts as
 * not loaded: the SRD has some of each, so nobody takes one for missing.
 */
export async function srdEntries(kind: ContentKind): Promise<ReadonlyMap<string, SrdEntryResponse>> {
  const entries = await readEntries(kind);
  if (entries.size === 0) throw new Error(`No SRD entries of kind ${kind}`);
  return entries;
}

async function readEntries(kind: ContentKind): Promise<Map<string, SrdEntryResponse>> {
  const part = partOf(kind);
  const files = await addressOf(part);
  if (part === 'monsters') return new Map((await Promise.all(files.map(readMonsters))).flat().map((entry) => [entry.slug, entry]));
  const entries = new Map<string, SrdEntryResponse>();
  for (const source of await readRulesSources(files)) {
    if (source.kind !== kind || !source.slug || !isSrdData(source.data)) continue;
    const image = parseSrdImage(source.image);
    entries.set(source.slug, {
      kind,
      slug: source.slug,
      name: source.name,
      description: source.description ?? { en: '' },
      data: source.data,
      ...(source.modified ? { modified: true as const } : {}),
      ...(image ? { image } : {}),
      ...(source.textFacts !== undefined ? { textFacts: source.textFacts } : {}),
    });
  }
  return entries;
}

/** Null for an entry the SRD doesn't have; throws when the file can't be loaded */
export const srdEntry = async (kind: ContentKind, slug: string): Promise<SrdEntryResponse | null> => (await srdEntries(kind)).get(slug) ?? null;
