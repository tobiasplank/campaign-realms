/** Security headers of the middleware (audit fix plan WP-22, F-A2-11, SEC-11) */
import { describe, expect, it } from 'vitest';
import { neverStored, securityHeaders, withSecurityHeaders } from '../securityHeaders';

describe('securityHeaders', () => {
  it('keeps everything on our own origin and forbids framing', () => {
    const csp = securityHeaders(false)['Content-Security-Policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self';");
    expect(csp).not.toMatch(/https?:/);
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it('sets the plain headers, HSTS only outside development', () => {
    const production = securityHeaders(false);
    expect(production).toMatchObject({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    expect(production['Strict-Transport-Security']).toBeDefined();
    expect(securityHeaders(true)['Strict-Transport-Security']).toBeUndefined();
    expect(securityHeaders(true)['Content-Security-Policy']).toContain('ws:');
  });
});

describe('neverStored', () => {
  it('keeps pages and redirects out of every cache', () => {
    for (const response of [new Response('x', { headers: { 'Cache-Control': 'max-age=60' } }), Response.redirect('http://localhost/login', 302)]) expect(neverStored(withSecurityHeaders(response, false)).headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('withSecurityHeaders', () => {
  it('adds the headers and keeps those a route set', () => {
    const response = withSecurityHeaders(new Response('x', { headers: { 'Referrer-Policy': 'no-referrer' } }), false);
    expect(response.headers.get('X-Frame-Options')).toBe('DENY');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
  });

  it('copies responses with immutable headers', () => {
    const response = withSecurityHeaders(Response.redirect('http://localhost/login', 302), false);
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('http://localhost/login');
    expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
  });
});
