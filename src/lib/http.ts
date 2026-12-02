/** JSON response helper for API routes. */
export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Returns `target` only if it is a same-origin path, otherwise `fallback`.
 * Blocks open redirects such as `//evil.example`, `/\evil.example` and
 * absolute URLs passed through ?redirect= or ?next=.
 */
export function safeRedirectPath(target: string | null | undefined, fallback = '/dashboard'): string {
  if (!target || !target.startsWith('/') || target.startsWith('//') || target.includes('\\')) return fallback;
  try {
    const url = new URL(target, 'http://localhost');
    return url.origin === 'http://localhost' ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}
