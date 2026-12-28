/**
 * Security headers for every response (audit fix plan WP-22, F-A2-11, rule
 * SEC-11). The middleware adds them; Cloudflare and Caddy in front add
 * nothing of their own.
 *
 * The Content Security Policy keeps everything on our own origin ([ASSET-1]):
 * scripts, styles, fonts, images and requests. 'unsafe-inline' stays for
 * scripts and styles because Astro inlines its hydration and theme scripts
 * and islands set style attributes; 'wasm-unsafe-eval' lets the Argon2 key
 * derivation (hash-wasm) run. Decrypted images and exports are blob: URLs.
 */

/** Header name -> value; `dev` adds what Vite's dev server needs (its websocket) */
export function securityHeaders(dev: boolean): Record<string, string> {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    ...(dev ? {} : { 'Strict-Transport-Security': 'max-age=31536000' }),
  };
}

/**
 * Adds the headers to `response`; responses with immutable headers (for
 * example from `Response.redirect`) are copied first. Headers a route set on
 * purpose stay.
 */
export function withSecurityHeaders(response: Response, dev: boolean): Response {
  let target = response;
  try {
    response.headers.set('X-Content-Type-Options', 'nosniff');
  } catch {
    target = new Response(response.body, { status: response.status, statusText: response.statusText, headers: new Headers(response.headers) });
  }
  for (const [name, value] of Object.entries(securityHeaders(dev))) if (!target.headers.has(name)) target.headers.set(name, value);
  return target;
}

/** An answer that holds only for this moment; takes what `withSecurityHeaders` returned, whose headers can be changed */
export function neverStored(response: Response): Response {
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
