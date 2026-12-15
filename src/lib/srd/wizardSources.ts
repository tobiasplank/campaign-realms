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

export function loadWizardSources(): Promise<ContentSource[]> {
  cachedSources ??= fetchWire('/api/srd/wizard', undefined, looseObject({ sources: arr(sourceWire) }), (status) => new Error(`HTTP ${status}`))
    .then((body) => body.sources)
    .catch((err: unknown) => {
      cachedSources = null;
      throw err;
    });
  return cachedSources;
}
