/**
 * Retention of campaign messages (plan section 8.8).
 *
 * The database deletes expired messages hourly. Clients additionally drop
 * messages that are already past the campaign's setting, so the view is
 * correct between two runs of the job.
 */
import type { MessageRetentionMode } from '../../types/database.types';

/** Upper limit in every mode */
export const MESSAGE_RETENTION_MAX_DAYS = 30;
export const MESSAGE_RETENTION_DAYS_MIN = 1;
export const MESSAGE_RETENTION_SESSIONS_MIN = 1;
export const MESSAGE_RETENTION_SESSIONS_MAX = 10;

export interface MessageRetention {
  mode: MessageRetentionMode;
  days: number;
  sessions: number;
}

export const DEFAULT_MESSAGE_RETENTION: MessageRetention = { mode: 'days', days: 30, sessions: 3 };

const DAY_MS = 24 * 60 * 60 * 1000;

const isIntInRange = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** Validates untrusted input (API bodies); null when invalid */
export function parseMessageRetention(value: unknown): MessageRetention | null {
  if (typeof value !== 'object' || value === null) return null;
  const { mode, days, sessions } = value as Record<string, unknown>;
  if (mode !== 'days' && mode !== 'sessions') return null;
  if (!isIntInRange(days, MESSAGE_RETENTION_DAYS_MIN, MESSAGE_RETENTION_MAX_DAYS)) return null;
  if (!isIntInRange(sessions, MESSAGE_RETENTION_SESSIONS_MIN, MESSAGE_RETENTION_SESSIONS_MAX)) return null;
  return { mode, days, sessions };
}

/**
 * Oldest creation time a campaign keeps, same rule as
 * private.message_retention_cutoff: never older than 30 days; in session
 * mode the start of the N-th most recent session.
 */
export function messageRetentionCutoff(
  retention: MessageRetention,
  sessionStarts: readonly Date[],
  now: Date = new Date(),
): Date {
  const hardLimit = now.getTime() - MESSAGE_RETENTION_MAX_DAYS * DAY_MS;
  let cutoff: number;
  if (retention.mode === 'days') {
    cutoff = now.getTime() - retention.days * DAY_MS;
  } else {
    const newestFirst = sessionStarts.map((date) => date.getTime()).sort((a, b) => b - a);
    cutoff = newestFirst[retention.sessions - 1] ?? Number.NEGATIVE_INFINITY;
  }
  return new Date(Math.max(hardLimit, cutoff));
}

export const isMessageExpired = (createdAt: Date, cutoff: Date): boolean => createdAt.getTime() < cutoff.getTime();
