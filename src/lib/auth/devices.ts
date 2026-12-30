/**
 * Known devices of an account, for the mail about a sign-in from a new one.
 * A device is a random value in an httpOnly cookie; the database keeps only
 * its digest (`account_devices`). Server only.
 */
import { randomBytes } from 'node:crypto';
import type { APIContext } from 'astro';
import type { User } from '@supabase/supabase-js';
import { errorCode } from '../api/errors';
import { sendSecurityMail } from '../mail/security';
import { createSupabaseServiceClient } from '../supabase';
import { noteEvent } from './accountEvents';
import { sha256Hex } from './seedReset';

export const DEVICE_COOKIE = 'realm_device';
/** Since the last use; the nightly purge counts the same */
const DEVICE_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
const DEVICE_VALUE = /^[A-Za-z0-9_-]{43}$/;
/** An account this young signs in for the first time: nothing to warn about */
const FRESH_ACCOUNT_MS = 60 * 60 * 1000;

/** As the browser of the assistant's sign-ins; the pages say it in their language */
export const ASSISTANT = 'Assistant';

const BROWSERS: [pattern: RegExp, name: string][] = [
  // Our own program on a member's computer (mcp/src/runtime.ts)
  [/^CampaignRealmsAssistant\b/, ASSISTANT],
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\b(?:OPR|Opera)\//, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//, 'Chrome'],
  [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];
const SYSTEMS: [pattern: RegExp, name: string][] = [
  [/\biPhone\b/, 'iPhone'],
  [/\biPad\b/, 'iPad'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bMacintosh\b/, 'macOS'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bLinux\b/, 'Linux'],
];

/** What an account's list of devices and its history say about a request */
export interface DeviceNames {
  browser: string | null;
  system: string | null;
  /** Two letters, from the network that passes requests on to us; null when it says none */
  country: string | null;
}

/** Fixed names, never the headers' own words. `XX` and `T1` stand for no country (unknown, Tor) */
export function deviceNames(headers: Pick<Headers, 'get'>): DeviceNames {
  const agent = headers.get('user-agent') ?? '';
  const nameIn = (list: [RegExp, string][]) => list.find(([pattern]) => pattern.test(agent))?.[1] ?? null;
  const country = headers.get('cf-ipcountry') ?? '';
  return { browser: nameIn(BROWSERS), system: nameIn(SYSTEMS), country: /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : null };
}

/** Browser and system for a mail; null when neither is known */
export function describeDevice(headers: Pick<Headers, 'get'>): string | null {
  const { browser, system } = deviceNames(headers);
  return [browser, system].filter(Boolean).join(', ') || null;
}

const keepDevice = ({ cookies, url }: Pick<APIContext, 'cookies' | 'url'>, device: string): void =>
  cookies.set(DEVICE_COOKIE, device, { path: '/', maxAge: DEVICE_COOKIE_MAX_AGE, httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' });

/** Gives this browser's device its full time again and returns its digest; null when it has none */
export function renewDevice(context: Pick<APIContext, 'cookies' | 'url'>): string | null {
  const stored = context.cookies.get(DEVICE_COOKIE)?.value;
  if (!stored || !DEVICE_VALUE.test(stored)) return null;
  keepDevice(context, stored);
  return sha256Hex(stored);
}

/** Digest of this browser's device when the account has signed in with it before; null also when nobody can say */
export async function knownDevice(context: Pick<APIContext, 'cookies'>, userId: string): Promise<string | null> {
  const stored = context.cookies.get(DEVICE_COOKIE)?.value;
  const service = stored && DEVICE_VALUE.test(stored) ? createSupabaseServiceClient() : null;
  if (!stored || !service) return null;
  const hash = sha256Hex(stored);
  const { data, error } = await service.from('account_devices').select('id').eq('user_id', userId).eq('device_hash', hash).maybeSingle();
  if (error) console.error('[auth] Looking up the device failed:', errorCode(error));
  return data ? hash : null;
}

/** Whether a sign-in deserves a mail, from what the database says about the device */
export const isStrangeDevice = (seen: string | null, createdAt: string, now: number): boolean =>
  seen === 'new' || (seen === 'first' && now - Date.parse(createdAt) > FRESH_ACCOUNT_MS);

/**
 * Remembers the device of a completed sign-in (second factor included) and
 * tells the owner about one the account hasn't seen, unless a mail with a code
 * just did (`told`). Never fails the sign-in.
 */
export async function noteSignIn(context: Pick<APIContext, 'cookies' | 'request' | 'url'>, user: User, { told = false } = {}): Promise<void> {
  try {
    const service = createSupabaseServiceClient();
    if (!service) return;
    const stored = context.cookies.get(DEVICE_COOKIE)?.value;
    const device = stored && DEVICE_VALUE.test(stored) ? stored : randomBytes(32).toString('base64url');
    const { data, error } = await service.rpc('note_account_device', { p_user_id: user.id, p_device_hash: sha256Hex(device) });
    if (error) {
      console.error('[auth] Remembering the device failed:', errorCode(error));
      return;
    }
    keepDevice(context, device);
    if (!isStrangeDevice(data, user.created_at, Date.now())) return;
    await noteEvent(context, user.id, 'newDevice');
    if (!told) {
      void sendSecurityMail(user, 'newDevice', { origin: context.url.origin, device: describeDevice(context.request.headers) });
    }
  } catch (err) {
    console.error('[auth] Remembering the device failed:', errorCode(err));
  }
}
