/**
 * In-app notifications (phase 13): kinds, the shape the API returns and
 * the page each notification leads to. Rows hold ids only; the API
 * resolves campaign titles, usernames and public ids when it reads them.
 */
import { campaignPath } from '../campaign/invites';
import { isLogSeverity, type LogSeverity } from '../campaign/logs';
import { UUID } from '../validate';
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
    case 'proposal_answered':
    case 'character_leveled':
      return characterPublicId ? `${campaign}/players/${characterPublicId}/review` : `${campaign}/players`;
    case 'character_approved':
    case 'character_received':
    case 'proposal_received':
    case 'xp_awarded':
    case 'level_granted':
      return characterPublicId ? `/characters/${characterPublicId}` : campaign;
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


/** The body of POST /api/notifications: either a list of ids or all */
export function parseMarkRead(body: unknown): { all: true } | { ids: string[] } | null {
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  if (record.all === true) return { all: true };
  if (Array.isArray(record.ids) && record.ids.length > 0 && record.ids.length <= 100 && record.ids.every((id) => typeof id === 'string' && UUID.test(id))) {
    return { ids: [...new Set(record.ids as string[])] };
  }
  return null;
}
