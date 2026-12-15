/**
 * Private journals of campaigns the member left (phase J2): readable,
 * exportable and deletable for LEFT_JOURNAL_DAYS after leaving. The key is
 * derived from the member's own identity, so the browser still opens them
 * without any campaign key.
 */
import type { Identity } from '../crypto/identity';
import type { LeftJournalSummary } from '../../pages/api/journal/left';
import { openPrivateEntries, privateJournalRowWire, type OpenPrivateEntry } from './store';
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, int, looseObject, obj, raw, str, type Parser } from '../api/wire';
import type { ExportDocument, ExportEntry } from './export';

export type { LeftJournalSummary };

export const LEFT_JOURNAL_DAYS = 30;

const DAY_MS = 86_400_000;

/** When the nightly job deletes the journal */
export function readableUntil(leftAt: string): Date {
  return new Date(new Date(leftAt).getTime() + LEFT_JOURNAL_DAYS * DAY_MS);
}

/** Whole days left before deletion, never below 0 */
export function daysLeft(leftAt: string, now: Date): number {
  return Math.max(0, Math.ceil((readableUntil(leftAt).getTime() - now.getTime()) / DAY_MS));
}

export interface LeftExportLabels {
  title: string;
  subtitle: string;
  heading: string;
  untitled: string;
  commentsHeading: string;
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

const summaryWire: Parser<LeftJournalSummary> = obj({ campaignId: str, title: str, leftAt: str, entries: int });

const leftUrl = (campaignId?: string) => (campaignId ? `/api/journal/left?campaign=${encodeURIComponent(campaignId)}` : '/api/journal/left');

export async function fetchLeftJournals(): Promise<LeftJournalSummary[]> {
  return (await request(leftUrl(), undefined, looseObject({ journals: arr(summaryWire) }))).journals;
}

export async function openLeftJournal(campaignId: string, identity: Identity): Promise<{ entries: OpenPrivateEntry[]; unreadable: number }> {
  const body = await request(leftUrl(campaignId), undefined, looseObject({ entries: arr(privateJournalRowWire) }));
  return openPrivateEntries(campaignId, body.entries, identity);
}

export async function deleteLeftJournal(campaignId: string): Promise<void> {
  await request(leftUrl(campaignId), { method: 'DELETE' }, raw);
}
