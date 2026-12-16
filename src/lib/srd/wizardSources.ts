/**
 * The SRD rules content of the character wizard, fetched on demand from
 * /api/srd/wizard by islands that need it only sometimes (Commoner class
 * levels, the shop automat deriving a customer's starting equipment).
 */
import type { ContentSource } from '../rules/srd521/content';
import { fetchWire } from '../api/client';
import { arr, bool, looseObject, narrowed, obj, oneOf, raw, str, type Parser } from '../api/wire';
import { CONTENT_KINDS, parseLocalizedText } from './content';

/** Shape only: `createRulesContent` checks every entry's data and rejects what fails */
const sourceWire: Parser<ContentSource> = obj(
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

/** Loaded once per page; the SRD only changes with a new seed */
let cachedSources: Promise<ContentSource[]> | null = null;

/**
 * One fetch of the sources; `language` asks for the names in that language
 * where the account chose none (the assistant has no browser language, plan
 * 20261215_plan_claude_mcp_server.md)
 */
export async function fetchWizardSources(language?: string): Promise<ContentSource[]> {
  const init = language ? { headers: { 'Accept-Language': language } } : undefined;
  return (await fetchWire('/api/srd/wizard', init, looseObject({ sources: arr(sourceWire) }), (status) => new Error(`HTTP ${status}`))).sources;
}

export function loadWizardSources(): Promise<ContentSource[]> {
  cachedSources ??= fetchWizardSources().catch((err: unknown) => {
      cachedSources = null;
      throw err;
    });
  return cachedSources;
}
