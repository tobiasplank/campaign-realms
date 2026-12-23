/**
 * Requests every page of an area starts with (campaign keys, rules files)
 * leave from the page's head, before its scripts are loaded (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S7). The server lists them in
 * `Astro.locals.early`, BaseDocument.astro sends them, and `apiFetch` hands
 * the waiting answer to the first one who asks for that address.
 */

/** An answer on its way; null when the request failed, so the caller asks again */
export interface EarlyAnswer {
  askedAt: number;
  answer: Promise<Response | null>;
}

declare global {
  interface Window {
    realmEarly?: Partial<Record<string, EarlyAnswer>>;
  }
}

/** Longest use of an answer nobody asked for, as for shared loads (shared.ts) */
const FRESH_MS = 60_000;

/** The early answer to `url`, handed out once */
export async function takeEarly(url: string): Promise<Response | null> {
  if (typeof window === 'undefined') return null;
  const early = window.realmEarly?.[url];
  if (!early) return null;
  delete window.realmEarly?.[url];
  if (Date.now() - early.askedAt > FRESH_MS) return null;
  const response = await early.answer;
  return response?.ok ? response : null;
}

/** Whether an early answer to `url` is still there */
export const waitsEarly = (url: string): boolean => typeof window !== 'undefined' && window.realmEarly?.[url] !== undefined;

/** This page wrote something that matters or heard of a change (shared.ts): what was asked before may be out of date */
export function dropEarly(): void {
  if (typeof window !== 'undefined') delete window.realmEarly;
}
