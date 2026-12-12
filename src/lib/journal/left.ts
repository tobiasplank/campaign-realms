/**
 * Private journals of campaigns the member left (phase J2): readable,
 * exportable and deletable for LEFT_JOURNAL_DAYS after leaving. The key is
 * derived from the member's own identity, so the browser still opens them
 * without any campaign key.
 */
import type { Identity } from '../crypto/identity';
import type { LeftJournalSummary } from '../../pages/api/journal/left';
import type { PrivateJournalRow } from '../../pages/api/campaigns/[id]/journal';
import { openPrivateEntries, type OpenPrivateEntry } from './store';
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

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...init });
  if (!response.ok) throw new Error(`left journal request failed: ${response.status}`);
  return (await response.json()) as T;
}

const leftUrl = (campaignId?: string) => (campaignId ? `/api/journal/left?campaign=${encodeURIComponent(campaignId)}` : '/api/journal/left');

export async function fetchLeftJournals(): Promise<LeftJournalSummary[]> {
  return (await request<{ journals: LeftJournalSummary[] }>(leftUrl())).journals;
}

export async function openLeftJournal(campaignId: string, identity: Identity): Promise<{ entries: OpenPrivateEntry[]; unreadable: number }> {
  const body = await request<{ entries: PrivateJournalRow[] }>(leftUrl(campaignId));
  return openPrivateEntries(campaignId, body.entries, identity);
}

export async function deleteLeftJournal(campaignId: string): Promise<void> {
  await request(leftUrl(campaignId), { method: 'DELETE' });
}
