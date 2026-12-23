/**
 * The SRD rules data as files the browser keeps (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S7): pages name the addresses
 * of the parts they need, each with the version of its content, so a member
 * loads a part once and again only after a change. Server side:
 * rulesFilesServer.ts; islands: components/base/withRules.tsx.
 */
import { arr, looseObject, narrowed, obj, oneOf, raw, str, bool, type Parser } from '../api/wire';
import { fetchWire } from '../api/client';
import type { ContentSource } from '../rules/srd521/content';
import type { SrdIndexEntry } from '../campaignContent/resolve';
import { indexEntryWire } from './client';
import { CONTENT_KINDS, parseLocalizedText } from './content';

/** `items`; `options`: classes, spells, species, backgrounds, feats, languages; `names`: names and list facts of every entry */
export const RULES_PARTS = ['items', 'options', 'names'] as const;
export type RulesPart = (typeof RULES_PARTS)[number];

/** Parts that together are the sources of the rules engine */
export const SOURCE_PARTS = ['options', 'items'] as const satisfies readonly RulesPart[];

/** Shape only: `createRulesContent` checks every entry's data and rejects what fails */
export const sourceWire: Parser<ContentSource> = obj(
  { kind: oneOf(CONTENT_KINDS), name: narrowed(parseLocalizedText), data: raw },
  {
    slug: str,
    ref: str,
    description: narrowed(parseLocalizedText),
    category: str,
    requiresApproval: bool,
    lineageId: str,
    modified: narrowed((value) => (value === true ? true : null)),
  },
);

/** Files read on this page, by address; the content of an address never changes */
const read = new Map<string, Promise<unknown>>();

function readFile<T>(address: string, parser: Parser<T>): Promise<T> {
  const known = read.get(address) as Promise<T> | undefined;
  if (known) return known;
  const request = fetchWire(address, undefined, parser, (status) => new Error(`HTTP ${status}`));
  read.set(address, request);
  request.catch(() => read.delete(address));
  return request;
}

const sourcesWire = looseObject({ sources: arr(sourceWire) });
const namesWire = looseObject({ entries: arr(indexEntryWire) });

/** The rules engine's sources from the files at `addresses` */
export async function readRulesSources(addresses: readonly string[]): Promise<ContentSource[]> {
  return (await Promise.all(addresses.map((address) => readFile(address, sourcesWire)))).flatMap((file) => file.sources);
}

/** Names and list facts from the `names` file */
export async function readSrdNames(addresses: readonly string[]): Promise<SrdIndexEntry[]> {
  return (await Promise.all(addresses.map((address) => readFile(address, namesWire)))).flatMap((file) => file.entries);
}
