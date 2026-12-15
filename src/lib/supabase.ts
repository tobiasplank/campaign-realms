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

export function createSupabaseServerClient(context: { cookies: AstroCookies; request: Request }): ServerClient {
  const cached = requestClients.get(context.cookies);
  if (cached) return cached;

  const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();

  const client = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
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

  requestClients.set(context.cookies, client);
  return client;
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
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
