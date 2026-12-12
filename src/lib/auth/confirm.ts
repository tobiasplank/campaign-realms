/**
 * Where confirmation emails send the user (phase 13). The email templates
 * append `&token_hash=...&type=...` to this URL, so it always carries a
 * query string. Supabase Auth only accepts it when it matches
 * `additional_redirect_urls` in supabase/config.toml.
 */
export function confirmRedirectUrl(origin: string, next: string): string {
  return `${origin}/api/auth/confirm?next=${encodeURIComponent(next)}`;
}
