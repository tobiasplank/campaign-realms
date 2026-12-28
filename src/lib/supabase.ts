/**
 * Supabase clients: the cookie session client per request (`@supabase/ssr`),
 * the anon client for password checks and the service role client for
 * server-only writes after a route's own checks ([SEC-3], [SEC-4]).
 */
import { createServerClient, parseCookieHeader, type CookieOptions } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import type { AstroCookies } from 'astro';
import type { Database } from '../types/database.types';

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

/** How long the reads of one client may be repeated while the database gives no answer */
const REPEAT_MS = 8000;

/**
 * The library repeats every failed read for about seven seconds. A page that
 * makes several, one after the other, would take half a minute to say that
 * something is wrong. All reads of a client share one limit: once the database
 * has been silent that long, a failure is final (500 is not repeated).
 */
export function repeatingReads(ask: typeof fetch): typeof fetch {
  let silentSince = 0;
  let lastFailed = 0;
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes('/rest/v1/') || (init?.method && init.method !== 'GET' && init.method !== 'HEAD')) return ask(input, init);
    const tooLong = () => {
      const now = Date.now();
      // A client that lives on (an open stream) starts anew when it asks again much later
      if (now - lastFailed >= REPEAT_MS) silentSince = now;
      lastFailed = now;
      return now - silentSince >= REPEAT_MS;
    };
    const final = () => Response.json({ message: 'no answer' }, { status: 500 });
    try {
      const response = await ask(input, init);
      if (response.status === 503 || response.status === 520) return tooLong() ? final() : response;
      lastFailed = 0;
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

/** How long a page tries to renew the session while the service gives no answer */
const RENEW_MS = 2000;

/** The session's cookies: the token (in pieces when it is long) and the account's data */
const SESSION_COOKIE = /-auth-token(?:-user)?(?:\.\d+)?$/;

export function createSupabaseServerClient(context: { cookies: AstroCookies; request: Request }): ServerClient {
  const cached = requestClients.get(context.cookies);
  if (cached) return cached;

  const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();

  // The library drops the session when renewing it is refused, also when the
  // service only takes no more requests just now. Then the cookies stay, until a new session replaces them.
  let keepSession = false;
  // It also asks again for half a minute while the service is down; nobody waits that long for a page
  let renewUntil = 0;
  const watchedFetch: typeof fetch = async (input, init) => {
    const ask = () => fetch(input, init); // eslint-disable-line no-restricted-syntax -- the server asks the sign-in service, not our API
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes('/token?grant_type=refresh_token')) return ask();
    renewUntil ||= Date.now() + RENEW_MS;
    const response = await ask().catch(() => Response.json({}, { status: 503 }));
    if (response.status >= 500 && Date.now() < renewUntil) return response;
    // Only a readable refusal ends the session; a proxy's error page says nothing about it
    const refused = response.status < 500 && response.status !== 429 && response.headers.get('content-type')?.includes('json');
    if (response.ok || refused) return response;
    keepSession = true;
    return Response.json({ error_code: 'over_request_rate_limit', msg: 'later' }, { status: 429 });
  };

  const client = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    global: { fetch: repeatingReads(watchedFetch) },
    cookies: {
      getAll() {
        return parseCookieHeader(context.request.headers.get('Cookie') ?? '').map(({ name, value }) => ({
          name,
          value: value ?? '',
        }));
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        if (cookiesToSet.some(({ name, value }) => value !== '' && SESSION_COOKIE.test(name))) keepSession = false;
        cookiesToSet.forEach(({ name, value, options }) => {
          if (keepSession && SESSION_COOKIE.test(name)) return;
          try {
            context.cookies.set(name, value, {
              ...options,
              path: options?.path ?? '/',
              sameSite: options?.sameSite ?? 'lax',
              httpOnly: options?.httpOnly ?? true,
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

  // The middleware asks who is signed in before every page and route. They take
  // its answer instead of asking again, until the request itself changes the sign-in.
  const askUser = client.auth.getUser.bind(client.auth);
  let confirmed: ReturnType<typeof askUser> | null = null;
  client.auth.onAuthStateChange(() => {
    confirmed = null;
  });
  client.auth.getUser = async (jwt) => {
    if (jwt) return askUser(jwt);
    if (confirmed) return confirmed;
    const answer = await askUser();
    if (!answer.error) confirmed = Promise.resolve(answer);
    return answer;
  };

  requestClients.set(context.cookies, client);
  return client;
}

/** Takes the session's cookies off this browser, also when the sign-in service gives no answer */
export function dropSessionCookies({ cookies, request }: { cookies: AstroCookies; request: Request }): void {
  for (const { name } of parseCookieHeader(request.headers.get('Cookie') ?? '')) if (SESSION_COOKIE.test(name)) cookies.delete(name, { path: '/' });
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
