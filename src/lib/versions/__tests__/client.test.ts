/** Which pages may still write (plan 01, section 6) */
import { describe, expect, it } from 'vitest';
import { clientState, parseServerVersions, refusesClient } from '../client';
import { serverVersions } from '../current';

const never = { version: '0.31.2-alpha', minClient: null };
const since31 = { version: '0.31.2-alpha', minClient: '0.31.0-alpha' };

describe('a page against the server', () => {
  it.each([
    ['0.31.2-alpha', 'ok'],
    ['0.31.0-alpha', 'ok'],
    ['0.31.0-alpha+dev', 'ok'],
    ['0.30.9-alpha', 'outdated'],
    ['0.31.3-alpha', 'ahead'],
    ['0.0.1-beta', 'ahead'],
    [null, 'outdated'],
    ['', 'outdated'],
    ['latest', 'outdated'],
    ['0.31.2-alpha, 9.9.9', 'outdated'],
  ] as const)('%s is %s', (client, state) => {
    expect(clientState(client, since31)).toBe(state);
  });

  it('counts a missing or forged version only once a change shut pages out', () => {
    expect([null, 'latest', '0.0.1-alpha'].map((client) => clientState(client, never))).toEqual(['ok', 'ok', 'ok']);
    // Going back to an older release needs no such change
    expect(clientState('0.32.0-alpha', never)).toBe('ahead');
  });

  it('compares stages first, so every alpha page is older than a beta', () => {
    expect(clientState('0.31.0-alpha', { version: '0.0.2-beta', minClient: '0.0.1-beta' })).toBe('outdated');
    expect(clientState('0.31.0-alpha', { version: '0.0.2-beta', minClient: '0.31.0-alpha' })).toBe('ok');
  });
});

describe('the refusal', () => {
  it('stops writing requests of outdated pages, never reading ones', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'delete']) expect(refusesClient(method, '/api/campaigns/x/journal', '0.30.0-alpha', since31)).toBe(true);
    for (const method of ['GET', 'HEAD', 'OPTIONS']) expect(refusesClient(method, '/api/campaigns/x/journal', '0.30.0-alpha', since31)).toBe(false);
    expect(refusesClient('POST', '/api/campaigns/x/journal', '0.31.1-alpha', since31)).toBe(false);
    expect(refusesClient('POST', '/campaigns/x', null, since31)).toBe(false);
    // Also where characters are stored: a page that can't read a new play state never writes over it
    for (const [method, path] of [['PUT', '/api/characters/x/sections/state'], ['POST', '/api/characters/x/play-requests']]) expect(refusesClient(method, path, '0.30.0-alpha', since31)).toBe(true);
  });

  it('leaves signing in and out and reports open', () => {
    expect(['/api/auth/logout', '/api/auth/mfa/challenge', '/api/bug-reports', '/api/feedback'].filter((path) => refusesClient('POST', path, null, since31))).toEqual([]);
    expect(refusesClient('POST', '/api/authors', null, since31)).toBe(true);
  });
});

describe('the client event', () => {
  it('reads what the server sends', () => {
    expect(parseServerVersions(JSON.parse(JSON.stringify(since31)))).toEqual(since31);
    expect(parseServerVersions({ version: '0.31.2-alpha+dev', minClient: null })).toEqual({ version: '0.31.2-alpha+dev', minClient: null });
    expect(parseServerVersions(serverVersions())).toEqual({ version: '0.0.0+test', minClient: null });
  });

  it.each([[{ version: '0.31.2-alpha' }], [{ ...since31, extra: 1 }], [{ version: 'new', minClient: null }], [{ version: '0.31.2-alpha', minClient: 'old' }], [{ version: '0.31.2-alpha', minClient: 3 }], [null], ['0.31.2-alpha']])('rejects %j', (value) => {
    expect(parseServerVersions(value)).toBeNull();
  });
});
