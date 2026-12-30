/**
 * What changed about an account, for its member only (`account_events`,
 * migration 20261230130000_devices_and_history.sql): the kind, the time and
 * where from (deviceNames in devices.ts), kept for 180 days. Never an
 * address, neither of the network nor of a mailbox. Server only.
 */
import type { APIContext } from 'astro';
import { errorCode } from '../api/errors';
import { createSupabaseServiceClient } from '../supabase';
import { deviceNames, type DeviceNames } from './devices';

export const ACCOUNT_EVENTS = [
  'newDevice', 'deviceSignedOut', 'signedOutEverywhere', 'passwordChanged', 'emailChanged',
  'appOn', 'appReplaced', 'appOff', 'recoveryCodeUsed', 'recoveryCodesRenewed',
  'seedRenewed', 'vaultPasswordChanged', 'providerConnected',
] as const;
export type AccountEventKind = (typeof ACCOUNT_EVENTS)[number];

export interface AccountEvent extends DeviceNames {
  kind: AccountEventKind;
  at: string;
}

/** Notes what just happened; when that fails, it happened all the same */
export async function noteEvent({ request }: Pick<APIContext, 'request'>, userId: string, kind: AccountEventKind): Promise<void> {
  try {
    const answer = await createSupabaseServiceClient()?.from('account_events').insert({ user_id: userId, event: kind, ...deviceNames(request.headers) });
    if (answer?.error) console.error('[auth] Noting a change of the account failed:', errorCode(answer.error));
  } catch (err) {
    console.error('[auth] Noting a change of the account failed:', errorCode(err));
  }
}

/** The newest first; null when they can't be read */
export async function readEvents(userId: string, limit: number): Promise<AccountEvent[] | null> {
  const service = createSupabaseServiceClient();
  if (!service) return null;
  const { data, error } = await service.from('account_events').select('event, browser, system, country, created_at').eq('user_id', userId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
  if (error) {
    console.error('[auth] Reading the changes of the account failed:', errorCode(error));
    return null;
  }
  return data.flatMap(({ event, browser, system, country, created_at }) => {
    const kind = ACCOUNT_EVENTS.find((known) => known === event);
    return kind ? [{ kind, at: created_at, browser, system, country }] : [];
  });
}
