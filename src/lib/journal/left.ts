/**
 * Private journals of campaigns the member left (phase J2): readable,
 * exportable and deletable for LEFT_JOURNAL_DAYS after leaving. The key is
 * derived from the member's own identity, so the browser still opens them
 * without any campaign key. The page after signing in loads this file only
 * once a journal is opened; its dates come from `leftDays.ts`.
 */
import type { Identity } from '../crypto/identity';
import type { LeftJournalSummary } from '../../pages/api/journal/left';
import { openPrivateEntries, privateJournalRowWire, type OpenPrivateEntry } from './store';
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, looseObject, raw, type Parser } from '../api/wire';
import type { ExportDocument, ExportEntry } from './export';
import { replaceMentions } from '../mentions';

export type { LeftJournalSummary };

export interface LeftExportLabels {
  title: string;
  subtitle: string;
  heading: string;
  untitled: string;
  commentsHeading: string;
}

/** SRD mentions keep a readable slug; campaign references become a placeholder */
export function plainText(text: string, unknown: string): string {
  return replaceMentions(text, (ref) => {
    const srd = /^srd:[a-z]+:([a-z0-9-]+)$/.exec(ref);
    return srd ? srd[1].replace(/-/g, ' ') : unknown;
  });
}

/**
 * The export of a left journal. Mentions can't be resolved without the
 * campaign keys, so `plain` replaces them (the caller passes a placeholder).
 */
export function leftJournalDocument(entries: readonly OpenPrivateEntry[], labels: LeftExportLabels, plain: (text: string) => string): ExportDocument {
  const oldestFirst = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    title: labels.title,
    subtitle: labels.subtitle,
    commentsHeading: labels.commentsHeading,
    untitled: labels.untitled,
    sections: [{ heading: labels.heading, entries: oldestFirst.map((entry): ExportEntry => ({ title: entry.payload.title, text: plain(entry.payload.text), createdAt: entry.createdAt, meta: [] })) }],
  };
}

const leftError: ErrorFactory = (status) => new Error(`left journal request failed: ${status}`);

const request = <T>(url: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T> => fetchWire(url, init, parser, leftError);

const leftUrl = (campaignId?: string) => (campaignId ? `/api/journal/left?campaign=${encodeURIComponent(campaignId)}` : '/api/journal/left');

export async function openLeftJournal(campaignId: string, identity: Identity): Promise<{ entries: OpenPrivateEntry[]; unreadable: number }> {
  const body = await request(leftUrl(campaignId), undefined, looseObject({ entries: arr(privateJournalRowWire) }));
  return openPrivateEntries(campaignId, body.entries, identity);
}

export async function deleteLeftJournal(campaignId: string): Promise<void> {
  await request(leftUrl(campaignId), { method: 'DELETE' }, raw);
}
