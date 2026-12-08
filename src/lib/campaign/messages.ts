/**
 * Retention of campaign messages (chat & rolls, plan section 8.8) and of the
 * campaign log (plan 20261208_plan_campaign_logs_and_storage.md): days
 * (1 to 365), the last 1 to 10 play sessions or unlimited. Both count
 * toward the campaign's storage quota; when it is full, the oldest rows of
 * the same module make room.
 *
 * The database deletes expired rows hourly. Clients additionally drop
 * messages that are already past the campaign's setting, so the view is
 * correct between two runs of the job.
 */
import type { MessageRetentionMode } from '../../types/database.types';

export const MESSAGE_RETENTION_DAYS_MIN = 1;
export const MESSAGE_RETENTION_MAX_DAYS = 365;
export const MESSAGE_RETENTION_SESSIONS_MIN = 1;
export const MESSAGE_RETENTION_SESSIONS_MAX = 10;

export interface MessageRetention {
  mode: MessageRetentionMode;
  days: number;
  sessions: number;
}

/** Retention of the campaign log; same shape and ranges as for messages */
export type LogRetention = MessageRetention;

export const DEFAULT_MESSAGE_RETENTION: MessageRetention = { mode: 'days', days: 30, sessions: 3 };
export const DEFAULT_LOG_RETENTION: LogRetention = { mode: 'days', days: 90, sessions: 10 };

const DAY_MS = 24 * 60 * 60 * 1000;

const isIntInRange = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** Validates untrusted input (API bodies); null when invalid */
export function parseMessageRetention(value: unknown): MessageRetention | null {
  if (typeof value !== 'object' || value === null) return null;
  const { mode, days, sessions } = value as Record<string, unknown>;
  if (mode !== 'days' && mode !== 'sessions' && mode !== 'unlimited') return null;
  if (!isIntInRange(days, MESSAGE_RETENTION_DAYS_MIN, MESSAGE_RETENTION_MAX_DAYS)) return null;
  if (!isIntInRange(sessions, MESSAGE_RETENTION_SESSIONS_MIN, MESSAGE_RETENTION_SESSIONS_MAX)) return null;
  return { mode, days, sessions };
}

/**
 * Oldest creation time a campaign keeps, same rule as
 * private.message_retention_cutoff: the number of days, the start of the
 * N-th most recent session (everything while there are fewer) or no limit.
 */
export function messageRetentionCutoff(
  retention: MessageRetention,
  sessionStarts: readonly Date[],
  now: Date = new Date(),
): Date {
  if (retention.mode === 'unlimited') return new Date(-8.64e15);
  if (retention.mode === 'days') return new Date(now.getTime() - retention.days * DAY_MS);
  const newestFirst = sessionStarts.map((date) => date.getTime()).sort((a, b) => b - a);
  return new Date(newestFirst[retention.sessions - 1] ?? -8.64e15);
}

export const isMessageExpired = (createdAt: Date, cutoff: Date): boolean => createdAt.getTime() < cutoff.getTime();
