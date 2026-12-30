/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

type SupabaseClient<Database = import('./types/database.types').Database, SchemaName extends string & keyof Database = 'public' extends keyof Database ? 'public' : string & keyof Database> = import('@supabase/supabase-js').SupabaseClient<Database, SchemaName>;
type Database = import('./types/database.types').Database;

/** Build id baked in by Vite `define` (astro.config.mjs); read it through `ownBuild()` */
declare const __REALM_BUILD__: string;
/** Version of the application baked in the same way; read it through `ownVersion()` */
declare const __REALM_VERSION__: string;
/** Oldest version whose pages may still write, baked in the same way; read it through `serverVersions()` */
declare const __REALM_MIN_CLIENT__: string | null;
/** Versions of the parts, baked in the same way; read them through `partVersions()` */
declare const __REALM_PARTS__: Partial<Record<import('./lib/versions/parts').PartId, string>>;
/** Versions since src/data/version-history.json ends, baked in the same way; read them through `builtReleases()` */
declare const __REALM_RELEASES__: import('./lib/versions/current').BuiltRelease[];
/** Newest migration of this build, baked in the same way; read it through `buildMigration()` */
declare const __REALM_MIGRATION__: string | null;
/** Number of the assistant's package, baked in by mcp/vite.config.ts only */
declare const __REALM_ASSISTANT_PACKAGE__: string;

declare namespace App {
  interface Locals {
    /** Language of the request, set by the middleware once the user is known */
    locale: import('./i18n').Locale;
    /** Translator bound to `locale`, set by the middleware (audit WP-06) */
    t: import('./i18n').Translator;
    user: {
      id: string;
      email?: string;
      /** The new address while its links wait to be opened (src/lib/auth/pendingAddress.ts) */
      pendingEmail?: string | null;
      username?: string;
      displayName?: string;
      avatarUrl?: string;
      mfaEnabled?: boolean;
      isAdmin?: boolean;
      isBanned?: boolean;
      /** Whether the account has a vault (public keys); undefined when unknown */
      hasIdentity?: boolean;
      /** Appearance and language stored in the account (src/lib/preferences.ts) */
      preferences: import('./lib/preferences').UserPreferences;
      /** Ids of the release notes ("What's new") the account hasn't seen yet, before the role filter (src/lib/releases/notes.ts) */
      unseenReleases: string[];
    } | null;
    /** Level of the confirmed session and whether the account has a second factor; null without a session */
    assurance?: import('./lib/auth/mfaGate').SessionAssurance | null;
    /** The cookies name a sign-in that was ended on purpose (src/lib/auth/sessionEnd.ts): the page drops what the browser keeps of it */
    sessionEnded?: boolean;
    /** The sign-in service gave no clear answer: `user` is null, but nobody was refused */
    signInUnclear?: boolean;
    supabase: SupabaseClient<Database>;
    /** Addresses the page asks for before its scripts run (src/lib/api/early.ts) */
    early?: string[];
  }
}
