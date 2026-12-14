/**
 * The SRD rules content of the character wizard, fetched on demand from
 * /api/srd/wizard by islands that need it only sometimes (Commoner class
 * levels, the shop automat deriving a customer's starting equipment).
 */
import type { ContentSource } from '../rules/srd521/content';

/** Loaded once per page; the SRD only changes with a new seed */
let cachedSources: Promise<ContentSource[]> | null = null;

export function loadWizardSources(): Promise<ContentSource[]> {
  cachedSources ??= fetch('/api/srd/wizard', { headers: { Accept: 'application/json' } })
    .then(async (response) => {
      const body = (await response.json().catch(() => ({}))) as { sources?: ContentSource[] };
      if (!response.ok || !Array.isArray(body.sources)) throw new Error(`HTTP ${response.status}`);
      return body.sources;
    })
    .catch((err: unknown) => {
      cachedSources = null;
      throw err;
    });
  return cachedSources;
}
