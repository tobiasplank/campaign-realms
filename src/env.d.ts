/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

type SupabaseClient<Database = any, SchemaName extends string & keyof Database = 'public' extends keyof Database ? 'public' : string & keyof Database> = import('@supabase/supabase-js').SupabaseClient<Database, SchemaName>;
type Database = import('./types/database.types').Database;

declare namespace App {
  interface Locals {
    locale?: import('./i18n').Locale;
    user: {
      id: string;
      email?: string;
      username?: string;
      displayName?: string;
      avatarUrl?: string;
      mfaEnabled?: boolean;
      isAdmin?: boolean;
      isBanned?: boolean;
      /** Whether the account has a vault (public keys); undefined when unknown */
      hasIdentity?: boolean;
    } | null;
    supabase: SupabaseClient<Database>;
  }
}
