import { describe, expect, it } from 'vitest';
import { CookieJar, MemoryStorage, resolveTarget } from '../runtime';

describe('MCP runtime (plan MCP server, M1)', () => {
  it('keeps, replaces and deletes cookies from Set-Cookie headers', () => {
    const jar = new CookieJar();
    const headers = new Headers();
    headers.append('set-cookie', 'sb-auth=abc; Path=/; HttpOnly');
    headers.append('set-cookie', 'preferred_locale=de; Path=/');
    jar.take(headers);
    expect(jar.header()).toBe('sb-auth=abc; preferred_locale=de');
    const next = new Headers();
    next.append('set-cookie', 'sb-auth=def; Path=/');
    next.append('set-cookie', 'preferred_locale=; Max-Age=0');
    jar.take(next);
    expect(jar.header()).toBe('sb-auth=def');
  });

  it('resolves relative paths against the server and refuses other origins', () => {
    const base = new URL('http://localhost:4321');
    expect(resolveTarget('/api/campaigns', base).href).toBe('http://localhost:4321/api/campaigns');
    expect(() => resolveTarget('https://example.org/api', base)).toThrow();
  });

  it('stores like the Web Storage interface', () => {
    const storage = new MemoryStorage();
    storage.setItem('a', '1');
    expect(storage.getItem('a')).toBe('1');
    expect(storage.key(0)).toBe('a');
    storage.removeItem('a');
    expect(storage.length).toBe(0);
  });
});
