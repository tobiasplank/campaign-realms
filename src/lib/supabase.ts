/**
 * Supabase clients: the cookie session client per request (`@supabase/ssr`),
 * the anon client for password checks and the service role client for
 * server-only writes after a route's own checks ([SEC-3], [SEC-4]).
 */
import { createServerClient, parseCookieHeader, type CookieOptions } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import type { AstroCookies } from 'astro';
import type { Database } from '../types/database.types';
import { STAY_COOKIE, STAY_SECONDS } from './auth/stayCookie';
import { isObject } from './validate';

export function getSupabaseConfig() {
  const supabaseUrl =
    import.meta.env.PUBLIC_SUPABASE_URL ||
    import.meta.env.SUPABASE_URL ||
    (typeof process !== 'undefined' ? (process.env.PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL) : '') ||
    '';

  const supabaseAnonKey =
    import.meta.env.PUBLIC_SUPABASE_ANON_KEY ||
    import.meta.env.SUPABASE_ANON_KEY ||
    import.meta.env.SUPABASE_KEY ||
    (typeof process !== 'undefined' ? (process.env.PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_KEY) : '') ||
    '';

  return { supabaseUrl, supabaseAnonKey };
}

/** How long reads may be repeated while the database gives no answer */
const REPEAT_MS = 8000;

/** Notes how long nothing but failures came back */
export function silenceWatch() {
  let since = 0;
  let lastFailed = 0;
  return {
    /** Another failure: the time since the first one in a row */
    failed(): number {
      const now = Date.now();
      // Asked again much later (an open stream, a quiet server): it starts anew
      if (now - lastFailed >= REPEAT_MS) since = now;
      lastFailed = now;
      return now - since;
    },
    answered(): void {
      lastFailed = 0;
    },
  };
}

/** Of all clients of this server: a page asks with several, one after the other */
const databaseSilence = silenceWatch();

/**
 * The library repeats every failed read for about seven seconds. A page that
 * makes several, one after the other, would take half a minute to say that
 * something is wrong. The reads of a client share one limit, and so do all
 * clients of this server: once the database has been silent that long, a
 * failure is final (500 is not repeated). Both, because while only some reads
 * fail others end the common silence.
 */
export function repeatingReads(ask: typeof fetch, everyone = databaseSilence): typeof fetch {
  const own = silenceWatch();
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes('/rest/v1/') || (init?.method && init.method !== 'GET' && init.method !== 'HEAD')) return ask(input, init);
    const tooLong = () => Math.max(own.failed(), everyone.failed()) >= REPEAT_MS;
    const final = () => Response.json({ message: 'no answer' }, { status: 500 });
    try {
      const response = await ask(input, init);
      if (response.status === 503 || response.status === 520) return tooLong() ? final() : response;
      own.answered();
      everyone.answered();
      return response;
    } catch (error) {
      if (init?.signal?.aborted || !tooLong()) throw error;
      return final();
    }
  };
}

const ownFetch: typeof fetch = (input, init) => fetch(input, init); // eslint-disable-line no-restricted-syntax -- the server asks the database, not our API

export function createSupabaseAnonClient() {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();
  if (!supabaseUrl || !supabaseAnonKey) return null;
  return createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

type ServerClient = ReturnType<typeof createServerClient<Database>>;

// One client per request: middleware, pages and API routes share the same
// AstroCookies instance, so they get the same client. A second client would
// read the stale request cookies, refresh the session again and try to write
// cookies after the response has already started streaming.
const requestClients = new WeakMap<AstroCookies, ServerClient>();

/** How long a request tries to renew a sign-in: the library would go on for half a minute after a failure, but gives up when told that too many ask */
const RENEW_FOR_MS = 3_000;

/** How long a request waits for the service to say who is signed in: while it restarts, its gateway may hold the question for a minute */
const ASK_FOR_MS = 8_000;

/** Requests whose sign-in the service itself refused, unlike one the library could not even read */
const refusedRequests = new WeakSet<AstroCookies>();

type SignedIn = Awaited<ReturnType<ServerClient['auth']['getUser']>>;

export const refusedByService = (context: { cookies: AstroCookies }): boolean => refusedRequests.has(context.cookies);

/** How long the browser keeps the sign-in: without "Keep me signed in" until it closes */
const sessionMaxAge = (cookies: AstroCookies): number | undefined => (cookies.has(STAY_COOKIE) ? STAY_SECONDS : undefined);

export function createSupabaseServerClient(context: { cookies: AstroCookies; request: Request }): ServerClient {
  const cached = requestClients.get(context.cookies);
  if (cached) return cached;

  const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();

  let renewingSince = 0;
  // Who is signed in, once the service said so: kept by this request's client alone, never by the module
  let signedIn: SignedIn | null = null;
  let changes = 0;
  const askAgain = () => {
    signedIn = null;
    changes += 1;
  };
  const client = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    global: {
      fetch: repeatingReads(async (input, init) => {
        const address = input instanceof Request ? input.url : input.toString();
        const renews = address.startsWith(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`);
        if (renews) renewingSince ||= Date.now();
        // Signing in or out, confirming a factor and changing the account all write
        const writes = !renews && address.startsWith(`${supabaseUrl}/auth/v1/`) && (init?.method ?? 'GET') !== 'GET';
        if (writes) askAgain();
        // eslint-disable-next-line no-restricted-syntax -- the server asks the sign-in service and the database, not our own API
        const asked = fetch(input, address === `${supabaseUrl}/auth/v1/user` && init?.method === 'GET' ? { ...init, signal: AbortSignal.timeout(ASK_FOR_MS) } : init);
        const response = renews ? await asked.catch(() => new Response('{}', { status: 503 })) : await asked.finally(() => writes && askAgain());
        if (renews && response.status >= 500 && Date.now() - renewingSince > RENEW_FOR_MS) return new Response('{}', { status: 429 });
        if (response.status >= 400 && response.status < 500 && address.startsWith(`${supabaseUrl}/auth/v1/`)) refusedRequests.add(context.cookies);
        return response;
      }),
    },
    cookies: {
      getAll() {
        return parseCookieHeader(context.request.headers.get('Cookie') ?? '').map(({ name, value }) => ({
          name,
          value: value ?? '',
        }));
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value, options }) => {
          try {
            context.cookies.set(name, value, {
              ...options,
              // The library keeps every sign-in for 400 days; removing (no value) stays as it is
              ...(value ? { maxAge: sessionMaxAge(context.cookies), expires: undefined } : {}),
              path: options?.path ?? '/',
              sameSite: options?.sameSite ?? 'lax',
              // Only the server reads the sign-in
              httpOnly: true,
              secure: options?.secure ?? import.meta.env.PROD,
            });
          } catch (err) {
            // Late auth events (after streaming began) cannot set cookies anymore;
            // the next request refreshes the session again.
            console.warn('[supabase] Could not persist an auth cookie after the response started:', err instanceof Error ? err.name : 'unknown');
          }
        });
      },
    },
  });

  // The guard, the page and the route ask in turn: a later question without an answer must not look like nobody is signed in
  const ask = client.auth.getUser.bind(client.auth);
  client.auth.getUser = async (jwt) => {
    if (jwt !== undefined) return ask(jwt);
    if (signedIn) return signedIn;
    const before = changes;
    const answer = await ask();
    if (!answer.error && before === changes) signedIn = answer;
    return answer;
  };

  requestClients.set(context.cookies, client);
  return client;
}

/**
 * For the return from a sign-in provider: reads what the way there left in the
 * browser (the PKCE verifier) and writes no session, because that waits for
 * the second factor (auth/signInAttempt.ts).
 */
export function createSupabaseExchangeClient(context: { cookies: AstroCookies; request: Request }): ServerClient {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();
  return createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll: () => parseCookieHeader(context.request.headers.get('Cookie') ?? '').flatMap(({ name, value }) => (name.includes('-code-verifier') ? [{ name, value: value ?? '' }] : [])),
      setAll: (cookies) => {
        for (const { name, value } of cookies) if (!value && name.includes('-code-verifier')) context.cookies.delete(name, { path: '/' });
      },
    },
  });
}

const sessionCookies = (request: Request) => parseCookieHeader(request.headers.get('Cookie') ?? '').filter(({ name, value }) => value && /^sb-.+-auth-token(?:\.\d+)?$/.test(name));

/** The token the browser sent along, checked by nobody */
export function sentAccessToken(request: Request): string | undefined {
  const pieces = sessionCookies(request).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  try {
    const session: unknown = JSON.parse(Buffer.from(pieces.map(({ value }) => value).join('').replace(/^base64-/, ''), 'base64url').toString());
    return isObject(session) && typeof session.access_token === 'string' ? session.access_token : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the browser sent a sign-in along, a good one or not */
export const hasSessionCookies = (request: Request): boolean => sessionCookies(request).length > 0;

/**
 * Puts back the session cookies the client removed during this request (the
 * library drops them at most errors): a service that restarts or is busy says
 * nothing about a sign-in, and one that was ended is told to every page. The
 * next sign-in replaces them, signing out removes them. Cookies renewed during
 * this request stay.
 */
export function keepSessionCookies(context: { cookies: AstroCookies; request: Request }): void {
  const sent = sessionCookies(context.request);
  const base = sent[0]?.name.replace(/\.\d+$/, '');
  const renewed = [base, `${base}.0`].some((name) => {
    const now = context.cookies.get(name)?.value;
    return !!now && !sent.some((cookie) => cookie.name === name && cookie.value === now);
  });
  if (renewed) return;
  for (const { name, value } of sent) {
    if (context.cookies.get(name)?.value) continue;
    context.cookies.set(name, value, { path: '/', sameSite: 'lax', httpOnly: true, secure: import.meta.env.PROD, maxAge: sessionMaxAge(context.cookies) });
  }
}

/** Gives the session cookies their full time again, also those this request has just renewed */
export function extendSessionCookies(context: { cookies: AstroCookies; request: Request }): void {
  const base = sessionCookies(context.request)[0]?.name.replace(/\.\d+$/, '');
  if (!base) return;
  for (const name of [base, ...Array.from({ length: 10 }, (_, index) => `${base}.${index}`)]) {
    const value = context.cookies.get(name)?.value;
    if (value) context.cookies.set(name, value, { path: '/', sameSite: 'lax', httpOnly: true, secure: import.meta.env.PROD, maxAge: sessionMaxAge(context.cookies) });
  }
}

/** Removes the sign-in of the request from the browser, also one the library no longer knows */
export function dropSessionCookies(context: { cookies: AstroCookies; request: Request }): void {
  for (const { name } of sessionCookies(context.request)) context.cookies.delete(name, { path: '/' });
}

/** Service role key of the server (never sent to the browser) */
export function getServiceRoleKey(): string {
  return (
    import.meta.env.SUPABASE_SERVICE_ROLE_KEY ||
    import.meta.env.SUPABASE_SERVICE_KEY ||
    import.meta.env.SUPABASE_SECRET_KEY ||
    (typeof process !== 'undefined'
      ? process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_SERVICE_KEY ||
        process.env.SUPABASE_SECRET_KEY ||
        process.env.SERVICE_ROLE_KEY
      : '') ||
    '');
}

export function createSupabaseServiceClient() {
  const { supabaseUrl } = getSupabaseConfig();
  const serviceRoleKey = getServiceRoleKey();

  if (!serviceRoleKey || !supabaseUrl) {
    return null;
  }

  return createClient<Database>(supabaseUrl, serviceRoleKey, {
    global: { fetch: repeatingReads(ownFetch) },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
