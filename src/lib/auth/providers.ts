/**
 * Sign-in providers (phase 13). The buttons only show providers that
 * Supabase Auth has enabled (`[auth.external.*]` in supabase/config.toml or
 * the dashboard), read from the public GoTrue settings endpoint and cached
 * briefly, so a provider without credentials never leads to an error page.
 */
import type { IconName } from '../icons/all';
import { getSupabaseConfig } from '../supabase';
import { isObject } from '../validate';

export const SSO_PROVIDERS = ['google', 'discord', 'github'] as const;
export type SsoProvider = (typeof SSO_PROVIDERS)[number];

export const PROVIDER_ICONS: Record<SsoProvider, IconName> = { google: 'provider-google', discord: 'provider-discord', github: 'provider-github' };

export const isSsoProvider = (value: unknown): value is SsoProvider => SSO_PROVIDERS.some((provider) => provider === value);

const CACHE_MS = 60_000;
let cache: { at: number; providers: SsoProvider[] } | null = null;

/** The providers enabled in Supabase Auth, in button order; empty when the settings cannot be read */
export async function enabledSsoProviders(): Promise<SsoProvider[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.providers;
  const { supabaseUrl, supabaseAnonKey } = getSupabaseConfig();
  let providers: SsoProvider[] = [];
  try {
    // eslint-disable-next-line no-restricted-syntax -- server code asking the auth service, not our API
    const response = await fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey }, signal: AbortSignal.timeout(3000) });
    if (response.ok) {
      const settings: unknown = await response.json();
      const external = isObject(settings) && isObject(settings.external) ? settings.external : {};
      providers = SSO_PROVIDERS.filter((provider) => external[provider] === true);
    }
  } catch (error) {
    console.warn('[auth] Reading the enabled sign-in providers failed:', error instanceof Error ? error.name : 'unknown');
  }
  cache = { at: Date.now(), providers };
  return providers;
}
