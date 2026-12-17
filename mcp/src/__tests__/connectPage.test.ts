import { describe, expect, it } from 'vitest';
import { escapeHtml, renderPage } from '../connectPage';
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
