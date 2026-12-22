import { afterEach, describe, expect, it } from 'vitest';
import { escapeHtml, openConnectPage, renderPage, type ConnectLink } from '../connectPage';
import { CookieJar } from '../runtime';
import { Session } from '../session';
import { en } from '../../../src/i18n/en';

const labels = en.assistant.connect;

describe('local sign-in page (plan MCP server, M1)', () => {
  it('escapes text', () => {
    expect(escapeHtml('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  });

  it('asks for the step the session is in and nothing else', () => {
    const signIn = renderPage(labels, 'signed-out', '/t', 'en', null);
    expect(signIn).toContain('name="identifier"');
    expect(signIn).toContain('name="password"');
    expect(renderPage(labels, 'second-factor', '/t', 'en', null)).toContain('name="code"');
    expect(renderPage(labels, 'locked', '/t', 'en', null)).toContain('name="vault"');
    const done = renderPage(labels, 'ready', '/t', 'en', null);
    expect(done).not.toContain('<form');
    expect(done).toContain(labels.done);
  });

  it('loads nothing from outside and shows errors as alerts', () => {
    const page = renderPage(labels, 'signed-out', '/t', 'de', labels.failed);
    expect(page).not.toMatch(/<script|<link|https?:\/\//);
    expect(page).toContain('role="alert"');
    expect(page).toContain('lang="de"');
  });
});

describe('sign-in link over HTTP', () => {
  let link: ConnectLink | null = null;
  afterEach(() => link?.close());

  const open = async () => {
    const session = new Session({ base: new URL('http://localhost'), jar: new CookieJar(), onUnauthorized: null });
    session.signIn = async () => (session.phase = 'locked');
    link = await openConnectPage(session);
    return link.url;
  };
  const post = (url: string, origin: string) =>
    fetch(url, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: 'identifier=a&password=b' });

  it('lets browsers name the origin of its own form', async () => {
    const response = await fetch(await open());
    expect(response.status).toBe(200);
    // With 'no-referrer' browsers post "Origin: null" and every sign-in ends as an expired link
    expect(response.headers.get('referrer-policy')).toBe('same-origin');
  });

  it('takes the form from its own origin and goes on with the vault', async () => {
    const url = await open();
    const response = await post(url, new URL(url).origin);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('name="vault"');
  });

  it('refuses other and hidden origins', async () => {
    const url = await open();
    expect((await post(url, 'https://example.test')).status).toBe(403);
    expect((await post(url, 'null')).status).toBe(403);
  });
});
