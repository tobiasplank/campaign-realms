/**
 * Platform settings (`system_settings`: maintenance, registration, kill
 * switches, limits) with a short in-process cache. Reads fail open to the
 * defaults so a settings outage never locks everyone out.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, SystemSettings } from '../types/database.types';
import { createSupabaseServiceClient } from './supabase';

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  id: 1,
  auth_enabled: true,
  password_auth_allowed: true,
  mfa_enforced_globally: false,
  registration_open: true,
  maintenance_mode: false,
  maintenance_message: null,
  updated_at: new Date().toISOString(),
  updated_by: null,
};

let cachedSettings: SystemSettings | null = null;
let lastCacheTime = 0;
const CACHE_TTL_MS = 5000; // 5s short cache for high performance in middleware

/**
 * Fetches platform system settings, with graceful fallback to defaults if database row doesn't exist.
 */
export async function getSystemSettings(
  client?: SupabaseClient<Database> | null,
  forceRefresh = false
): Promise<SystemSettings> {
  const now = Date.now();
  if (!forceRefresh && cachedSettings && now - lastCacheTime < CACHE_TTL_MS) {
    return cachedSettings;
  }

  try {
    const db = client || createSupabaseServiceClient();
    if (!db) {
      return cachedSettings || DEFAULT_SYSTEM_SETTINGS;
    }

    // The public columns only: visitors without an account may not read
    // `updated_by` (an admin's user id, audit WP-13).
    const { data, error } = await db
      .from('system_settings')
      .select('id, auth_enabled, password_auth_allowed, mfa_enforced_globally, registration_open, maintenance_mode, maintenance_message, updated_at')
      .eq('id', 1)
      .maybeSingle();

    if (error || !data) {
      return cachedSettings || DEFAULT_SYSTEM_SETTINGS;
    }

    cachedSettings = { ...data, updated_by: null };
    lastCacheTime = now;
    return cachedSettings;
  } catch {
    return cachedSettings || DEFAULT_SYSTEM_SETTINGS;
  }
}

/**
 * Invalidate cached settings immediately after updates.
 */
export function invalidateSettingsCache() {
  cachedSettings = null;
  lastCacheTime = 0;
}
