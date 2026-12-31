/**
 * Campaign URLs and invite codes.
 *
 * Both use Crockford Base32 (digits plus letters without I, L, O, U), generated
 * in the database by private.random_code() (see migration
 * 20261203000000_uuid_v7_public_ids_and_invites.sql):
 * - campaign public_id: 10 lowercase characters, used in /campaigns/<public_id>
 * - invite code: 10 uppercase characters, shown as XXXXX-XXXXX
 *
 * The rules here mirror the database constraints; keep both in sync.
 */
import type { InviteRole } from '../../types/database.types';

export const PUBLIC_ID_PATTERN = /^[0-9a-hjkmnp-tv-z]{10}$/;
export const INVITE_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{10}$/;

export const INVITE_ROLES: readonly InviteRole[] = ['player', 'guest', 'dm'];
export const INVITE_EXPIRY_DAYS = [1, 7, 30] as const;
export const DEFAULT_INVITE_EXPIRY_DAYS = 7;
/** null means unlimited uses until the invite expires. */
export const INVITE_MAX_USES = [null, 1, 5, 10] as const;

/** Error keys raised by public.redeem_campaign_invite(). */
export const INVITE_ERROR_KEYS = ['invite_invalid', 'invite_expired', 'invite_used_up', 'invite_campaign_full'] as const;
export type InviteErrorKey = (typeof INVITE_ERROR_KEYS)[number] | 'invite_unknown';

export const campaignPath = (publicId: string): string => `/campaigns/${publicId}`;
/** Page of the running fight */
export const fightPath = (publicId: string): string => `${campaignPath(publicId)}/fight`;
/** Overview of the text items for DM roles (plan 06) */
export const textBoardPath = (publicId: string): string => `${campaignPath(publicId)}/players?tab=distribution&part=texts`;
/** Players' requests for items, for DM roles */
export const itemRequestsPath = (publicId: string): string => `${campaignPath(publicId)}/players?tab=distribution&part=requests`;
/** Route of the caller's keys; pages of the campaign ask for it early (src/lib/api/early.ts) */
export const campaignKeysUrl = (campaignId: string): string => `/api/campaigns/${campaignId}/keys`;
/** Choices after joining: create a character, bring one, or later (plan section 6.11) */
export const campaignWelcomePath = (publicId: string): string => `${campaignPath(publicId)}/welcome`;
export const invitePath = (code: string): string => `/join/${formatInviteCode(code)}`;

export const isPublicId = (value: string | undefined | null): value is string =>
  typeof value === 'string' && PUBLIC_ID_PATTERN.test(value);

/**
 * Normalizes user input like private.normalize_invite_code(): case-insensitive,
 * separators ignored, O read as 0 and I/L read as 1. Accepts a pasted invite
 * or registration link as well, also with text around it.
 */
export function normalizeInviteCode(input: string): string {
  const inLink = /(?:\/join\/|[?&]invite=)([0-9A-Za-z-]+)/.exec(input)?.[1];
  const lastSegment = inLink ?? input.trim().split(/[/?#]/).filter(Boolean).pop() ?? '';
  return lastSegment
    .replace(/[^0-9A-Za-z]/g, '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

export const isInviteCode = (value: string): boolean => INVITE_CODE_PATTERN.test(value);

/** XXXXXXXXXX -> XXXXX-XXXXX for display and links. */
export const formatInviteCode = (code: string): string =>
  code.length === 10 ? `${code.slice(0, 5)}-${code.slice(5)}` : code;

export function toInviteErrorKey(message: string | undefined | null): InviteErrorKey {
  const match = INVITE_ERROR_KEYS.find((key) => message?.includes(key));
  return match ?? 'invite_unknown';
}
