/**
 * The SRD rules content for code that needs it only sometimes (Commoner
 * class levels, the shop automat deriving a customer's starting equipment)
 * and whose page doesn't name the files: it asks for their addresses first.
 * The assistant reads every language at once from /api/srd/wizard.
 */
import type { ContentSource } from '../rules/srd521/content';
import { fetchWire } from '../api/client';
import { arr, looseObject, str } from '../api/wire';
import { readRulesSources, sourceWire } from './rulesFiles';

/** Loaded once per page */
let cachedSources: Promise<ContentSource[]> | null = null;

const httpError = (status: number) => new Error(`HTTP ${status}`);

/**
 * One fetch of the sources in every language, whatever the account chose
 * (the assistant names things in the language it is asked for, plan
 * 20261215_plan_claude_mcp_server.md)
 */
export async function fetchWizardSources(): Promise<ContentSource[]> {
  return (await fetchWire('/api/srd/wizard?languages=all', undefined, looseObject({ sources: arr(sourceWire) }), httpError)).sources;
}

export function loadWizardSources(): Promise<ContentSource[]> {
  cachedSources ??= fetchWire('/api/srd/rules', undefined, looseObject({ files: arr(str) }), httpError)
    .then(({ files }) => readRulesSources(files))
    .catch((err: unknown) => {
      cachedSources = null;
      throw err;
    });
  return cachedSources;
}
