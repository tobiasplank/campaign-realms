/**
 * In-app notifications (phase 13): kinds, the shape the API returns and
 * the page each notification leads to. Rows hold ids only; the API
 * resolves campaign titles, usernames and public ids when it reads them.
 */
import { campaignPath } from '../campaign/invites';
import { campaignCharacterPath, campaignProposalPath, characterPath, PROPOSAL_HASH } from '../characters/paths';
import { isLogSeverity, type LogSeverity } from '../campaign/logSeverity';
import { isObject, UUID } from '../validate';
import { arr, bool, int, looseObject, narrowed, nullable, obj, oneOf, str, type Parser } from '../api/wire';

export const NOTIFICATION_KINDS = [
  'member_joined',
  'character_submitted',
  'character_approved',
  'party_requested',
  'party_accepted',
  'proposal_received',
  'proposal_answered',
  'xp_awarded',
  'level_granted',
  'character_leveled',
  'advancement_requested',
  'campaign_log',
  'character_received',
  'checkpoint_missed',
  'character_edited',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const isNotificationKind = (value: unknown): value is NotificationKind => NOTIFICATION_KINDS.some((kind) => kind === value);

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  createdAt: string;
  read: boolean;
  /** Null when the campaign is no longer visible to the user */
  campaignTitle: string | null;
  actorName: string | null;
  href: string | null;
  /** campaign_log: the severity the unread entries reached */
  logSeverity?: LogSeverity;
}

export interface NotificationList {
  items: NotificationItem[];
  unread: number;
}

/** Parser of the `/api/notifications` answer (audit fix plan WP-21) */
export const notificationListWire: Parser<NotificationList> = looseObject({
  items: arr(
    obj(
      { id: str, kind: oneOf(NOTIFICATION_KINDS), createdAt: str, read: bool, campaignTitle: nullable(str), actorName: nullable(str), href: nullable(str) },
      { logSeverity: narrowed((value) => (isLogSeverity(value) ? value : null)) },
    ),
  ),
  unread: int,
});

/** Severity of a campaign_log notification from its subject key (`log:<campaign>:<severity>`) */
export function logSeverityOf(subjectKey: string | null): LogSeverity | null {
  const severity = subjectKey?.startsWith('log:') ? subjectKey.split(':')[2] : null;
  return isLogSeverity(severity) ? severity : null;
}

/** Where a notification leads; null when the campaign is gone */
export function notificationHref(kind: NotificationKind, campaignPublicId: string | null, characterPublicId: string | null, logSeverity: LogSeverity | null = null): string | null {
  if (!campaignPublicId) return null;
  const campaign = campaignPath(campaignPublicId);
  switch (kind) {
    case 'character_submitted':
    case 'character_leveled':
      return characterPublicId ? campaignCharacterPath(campaignPublicId, characterPublicId) : `${campaign}/players`;
    case 'proposal_answered':
      return characterPublicId ? campaignProposalPath(campaignPublicId, characterPublicId) : `${campaign}/players`;
    case 'proposal_received':
      return characterPublicId ? characterPath(characterPublicId) + PROPOSAL_HASH : campaign;
    case 'character_approved':
    case 'character_received':
    case 'character_edited':
    case 'xp_awarded':
    case 'level_granted':
      return characterPublicId ? `/characters/${characterPublicId}` : campaign;
    case 'checkpoint_missed':
      return characterPublicId ? `/characters/${characterPublicId}/checkpoints` : campaign;
    case 'member_joined':
    case 'party_requested':
    case 'advancement_requested':
      return `${campaign}/players`;
    case 'party_accepted':
      return campaign;
    case 'campaign_log':
      return logSeverity ? `${campaign}/logs?severity=${logSeverity}` : `${campaign}/logs`;
  }
}

/** At most this many ids per request (mark read, remove) */
const IDS_MAX = 100;

function idList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > IDS_MAX) return null;
  const ids: string[] = [];
  for (const id of value) {
    if (typeof id !== 'string' || !UUID.test(id)) return null;
    ids.push(id);
  }
  return [...new Set(ids)];
}

/** The body of POST /api/notifications: either a list of ids or all */
export function parseMarkRead(body: unknown): { all: true } | { ids: string[] } | null {
  if (!isObject(body)) return null;
  if (body.all === true) return { all: true };
  const ids = idList(body.ids);
  return ids ? { ids } : null;
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

export type ClearRequest = { ids: string[] } | { all: true; until: string };

/** Keys a DELETE /api/notifications body may carry */
export const CLEAR_KEYS = ['ids', 'all', 'until'] as const;

/**
 * The body of DELETE /api/notifications (plan 20261220, phase 7): a list of
 * ids, or all notifications created up to `until` (the newest one the member
 * saw), so one arriving while the undo toast shows stays.
 */
export function parseClear(body: Partial<Record<(typeof CLEAR_KEYS)[number], unknown>>): ClearRequest | null {
  if (body.all === true && body.ids === undefined) {
    const until = body.until;
    if (typeof until !== 'string' || !ISO_TIME.test(until) || Number.isNaN(Date.parse(until))) return null;
    return { all: true, until };
  }
  if (body.all !== undefined || body.until !== undefined) return null;
  const ids = idList(body.ids);
  return ids ? { ids } : null;
}
