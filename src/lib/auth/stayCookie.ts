/**
 * The cookie of "Keep me signed in" (staySignedIn.ts), apart so the Supabase
 * client can give the session cookies the same lifetime.
 */
export const STAY_COOKIE = 'realm_stay';
export const STAY_SECONDS = 30 * 24 * 60 * 60;
