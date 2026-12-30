/**
 * Storage quotas (plan section 8): error mapping and display helpers.
 * The database enforces the limits; this module only interprets its answers.
 */
import type { StorageSubjectType } from '../../types/database.types';

/** Which quota a write exceeded (detail of the database error) */
export const QUOTA_KINDS = [
  'user_text',
  'user_media',
  'user_rows',
  'campaign_text',
  'campaign_media',
  'campaign_maps',
  'campaign_rows',
  'owned_campaigns',
  'owned_campaigns_transfer',
  'owned_characters',
  'owned_characters_transfer',
  'reserve_characters',
  'character_grants',
  'campaign_npcs',
  'member_pictures',
  'member_picture_size',
] as const;
export type QuotaKind = (typeof QUOTA_KINDS)[number];

interface DatabaseError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

/** The exceeded quota, or null when the error is something else */
export function parseQuotaError(error: DatabaseError | null | undefined): QuotaKind | null {
  if (!error || (error.code !== 'PT413' && error.message !== 'quota_exceeded')) return null;
  const detail = error.details ?? '';
  return (QUOTA_KINDS as readonly string[]).includes(detail) ? (detail as QuotaKind) : 'user_text';
}

export const isRateLimitError = (error: DatabaseError | null | undefined): boolean =>
  Boolean(error && (error.code === 'PT429' || error.message === 'rate_limited'));

export interface StorageUsage {
  textBytes: number;
  mediaBytes: number;
  /** Maps of a campaign, counted apart from its other pictures */
  mapBytes: number;
}

export interface StorageLimits {
  textBytes: number;
  mediaBytes: number;
  /** 0 for users: maps belong to campaigns */
  mapBytes: number;
}

export interface PlanLimitsRow {
  user_text_bytes: number;
  user_media_bytes: number;
  campaign_text_bytes: number;
  campaign_media_bytes: number;
  campaign_map_bytes: number;
}

export const limitsFor = (subject: StorageSubjectType, limits: PlanLimitsRow): StorageLimits =>
  subject === 'user'
    ? { textBytes: limits.user_text_bytes, mediaBytes: limits.user_media_bytes, mapBytes: 0 }
    : { textBytes: limits.campaign_text_bytes, mediaBytes: limits.campaign_media_bytes, mapBytes: limits.campaign_map_bytes };

/** From here on DM roles read on the overview how full a campaign's texts or maps are (dismissable) */
const NOTICE_NEAR = 80;
/** From here on every page of the campaign says so */
const NOTICE_FULL = 95;

export interface StorageNotice {
  level: 'near' | 'full';
  /** Whole percent, at most 100 */
  percent: number;
}

/** What DM roles are told about the room for texts or for maps of their campaign; null while there is enough */
export function storageNotice(usedBytes: number, limitBytes: number, onOverview: boolean): StorageNotice | null {
  if (!(limitBytes > 0) || !(usedBytes >= 0)) return null;
  // Rounded down: never says "full" before it is
  const percent = Math.min(100, Math.floor((usedBytes / limitBytes) * 100));
  if (percent >= NOTICE_FULL) return { level: 'full', percent };
  return percent >= NOTICE_NEAR && onOverview ? { level: 'near', percent } : null;
}

const UNITS = ['B', 'KB', 'MB', 'GB'] as const;

/** Human-readable size with the locale's decimal separator, e.g. "3,2 MB" */
export function formatBytes(bytes: number, locale: string): string {
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(value)} ${UNITS[unit]}`;
}

/** Areas of a campaign's text storage (public.campaign_storage_breakdown) */
export const CAMPAIGN_STORAGE_MODULES = ['chat', 'logs', 'content', 'other'] as const;
export type CampaignStorageModule = (typeof CAMPAIGN_STORAGE_MODULES)[number];

/**
 * Text bytes per area from the rows of campaign_storage_breakdown; 'other'
 * is what the charged total holds beyond them (rules manifest, keys,
 * approvals, proposals). Unknown rows are ignored.
 */
export function campaignStorageBreakdown(rows: readonly { module: string; text_bytes: number }[], totalTextBytes: number): Record<CampaignStorageModule, number> {
  const result: Record<CampaignStorageModule, number> = { chat: 0, logs: 0, content: 0, other: 0 };
  for (const row of rows) {
    if ((row.module === 'chat' || row.module === 'logs' || row.module === 'content') && Number.isFinite(row.text_bytes)) result[row.module] = Math.max(0, row.text_bytes);
  }
  result.other = Math.max(0, totalTextBytes - result.chat - result.logs - result.content);
  return result;
}
