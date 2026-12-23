/**
 * The one entry check for platform admin routes and the admin page (audit fix
 * WP-02, documentation/20261214_audit_fixplan.md, findings F-A3-2, F-A3-7).
 * Order: session, admin flag read with the service role (never from locals or
 * metadata), a set-up second factor and an aal2 session, and only then the
 * service client is handed to the route.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { json } from '../http';
import { type Locale, translate } from '../../i18n';
import { createSupabaseServiceClient } from '../supabase';
import { readProfileFlags, type ProfileFlags } from './profileFlags';
import { hasMfaFactor, readSessionAssurance, type SessionAssurance } from './mfaGate';

/** Ban length the sign-in service takes (it knows no "forever"): a hundred years; lifted with `none` */
export const BAN_FOREVER = '876000h';

type ServiceClient = SupabaseClient<Database>;

export type AdminDenial = 'unauthenticated' | 'unavailable' | 'forbidden' | 'mfaSetupRequired' | 'mfaRequired';

const STATUS: Record<AdminDenial, number> = {
  unauthenticated: 401,
  unavailable: 503,
  forbidden: 403,
  mfaSetupRequired: 403,
  mfaRequired: 401,
};

export interface AdminCheckInput {
  userId: string | null;
  hasServiceClient: boolean;
  flags: ProfileFlags | null;
  assurance: SessionAssurance | null;
}

/** Pure decision; null means the caller is an admin with an aal2 session */
export function adminDenial({ userId, hasServiceClient, flags, assurance }: AdminCheckInput): AdminDenial | null {
  if (!userId) return 'unauthenticated';
  if (!hasServiceClient) return 'unavailable';
  if (!flags?.isAdmin || flags.isBanned) return 'forbidden';
  if (!assurance || !hasMfaFactor(assurance)) return 'mfaSetupRequired';
  if (assurance.current !== 'aal2') return 'mfaRequired';
  return null;
}

export type AdminRequest =
  | { ok: true; db: ServiceClient; userId: string; locale: Locale }
  | { ok: false; denial: AdminDenial; response: Response };

/** Runs the admin check for a request; routes use `db` only after `ok` */
export async function adminRequest(locals: App.Locals): Promise<AdminRequest> {
  const locale = locals.locale ?? 'en';
  const userId = locals.user?.id ?? null;
  const service = userId ? createSupabaseServiceClient() : null;
  const flags = userId ? await readProfileFlags(service, userId) : null;
  const assurance = flags?.isAdmin ? await readSessionAssurance(locals.supabase) : null;

  const denial = adminDenial({ userId, hasServiceClient: Boolean(service), flags, assurance });
  if (denial || !service || !userId) {
    const reason = denial ?? 'unavailable';
    return {
      ok: false,
      denial: reason,
      response: json({ success: false, code: reason, error: translate(locale, `auth.guard.${reason}`) }, STATUS[reason]),
    };
  }
  return { ok: true, db: service, userId, locale };
}
