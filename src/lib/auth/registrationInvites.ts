/**
 * Registration links for the closed alpha (migration
 * 20261213080000_registration_invites.sql). Codes use the same Crockford
 * Base32 format as campaign invites (src/lib/campaign/invites.ts).
 */
import { formatInviteCode, isInviteCode, normalizeInviteCode } from '../campaign/invites';

export const REGISTRATION_INVITE_EXPIRY_DAYS = [1, 3, 7, 14, 30] as const;
export const DEFAULT_REGISTRATION_INVITE_EXPIRY_DAYS = 7;
/** null means unlimited uses until the link expires */
export const REGISTRATION_INVITE_MAX_USES = [1, 2, 5, 10, null] as const;
export const REGISTRATION_INVITE_NOTE_MAX = 80;

export type RegistrationInviteStatus = 'active' | 'expired' | 'used_up' | 'revoked';

export interface RegistrationInviteSummary {
  id: string;
  code: string;
  note: string | null;
  expiresAt: string;
  maxUses: number | null;
  useCount: number;
  revokedAt: string | null;
  createdAt: string;
  /** Title of the coupled campaign, if any */
  campaignTitle: string | null;
  /** Usernames of the accounts registered through this link */
  usernames: string[];
}

export const registrationInvitePath = (code: string): string => `/register?invite=${formatInviteCode(code)}`;

export function registrationInviteStatus(
  invite: Pick<RegistrationInviteSummary, 'expiresAt' | 'maxUses' | 'useCount' | 'revokedAt'>,
  now: Date = new Date(),
): RegistrationInviteStatus {
  if (invite.revokedAt) return 'revoked';
  if (invite.maxUses !== null && invite.useCount >= invite.maxUses) return 'used_up';
  if (new Date(invite.expiresAt).getTime() <= now.getTime()) return 'expired';
  return 'active';
}

export interface RegistrationInviteInput {
  note: string | null;
  expiryDays: (typeof REGISTRATION_INVITE_EXPIRY_DAYS)[number];
  maxUses: number | null;
  /** Normalized campaign invite code to couple, if any */
  campaignInviteCode: string | null;
}

export type RegistrationInviteInputError = 'noteTooLong' | 'expiryInvalid' | 'maxUsesInvalid' | 'campaignInviteInvalid';

/** Validates the admin's create request; never trusts the client's numbers */
export function parseRegistrationInviteInput(body: unknown): RegistrationInviteInput | RegistrationInviteInputError {
  const value = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

  const rawNote = typeof value.note === 'string' ? value.note.trim() : '';
  if (rawNote.length > REGISTRATION_INVITE_NOTE_MAX) return 'noteTooLong';

  const expiryDays = REGISTRATION_INVITE_EXPIRY_DAYS.find((days) => days === value.expiryDays);
  if (expiryDays === undefined) return 'expiryInvalid';

  const maxUses = value.maxUses ?? null;
  if (!REGISTRATION_INVITE_MAX_USES.some((option) => option === maxUses)) return 'maxUsesInvalid';

  let campaignInviteCode: string | null = null;
  if (typeof value.campaignInvite === 'string' && value.campaignInvite.trim()) {
    const code = normalizeInviteCode(value.campaignInvite);
    if (!isInviteCode(code)) return 'campaignInviteInvalid';
    campaignInviteCode = code;
  }

  return { note: rawNote || null, expiryDays, maxUses: maxUses as number | null, campaignInviteCode };
}
