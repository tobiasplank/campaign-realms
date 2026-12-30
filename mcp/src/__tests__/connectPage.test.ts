import { afterEach, describe, expect, it } from 'vitest';
import { escapeHtml, openConnectPage, renderExpired, renderPage, type ConnectLink } from '../connectPage';
import { CookieJar } from '../runtime';
import { Session, SessionError, type SessionPhase } from '../session';
import { formatMessage } from '../../../src/lib/ui/format';
import { en } from '../../../src/i18n/en';

const labels = en.assistant.connect;
const page = (phase: SessionPhase, more: { message?: string } = {}) => renderPage(en, { phase, action: '/t', lang: 'en', ...more });

describe('local sign-in page (plan MCP server, M1)', () => {
  it('escapes text', () => {
    expect(escapeHtml('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  });

  it('asks for the step the session is in and nothing else', () => {
    const signIn = page('signed-out');
    expect(signIn).toContain('name="identifier"');
    expect(signIn).toContain('name="password"');
    expect(page('second-factor')).toContain('name="code"');
    expect(page('locked')).toContain('name="vault"');
    const done = page('ready');
    expect(done).not.toContain('<form');
    expect(done).toContain(labels.done);
  });

  it('says which of the three steps it is', () => {
    const step = (number: number, name: string) => escapeHtml(formatMessage(labels.step, { number, total: 3, name }));
    expect(page('signed-out')).toContain(step(1, labels.steps.signIn));
    expect(page('second-factor')).toContain(step(2, labels.steps.code));
    expect(page('locked')).toContain(step(3, labels.steps.vault));
    expect(page('ready')).not.toContain('class="step"');
  });

  it('offers a recovery code only where the app asks, in a form of its own', () => {
    const forms = (html: string) => html.match(/<form/g)?.length;
    expect(forms(page('second-factor'))).toBe(2);
    expect(page('second-factor')).toContain(labels.useRecovery);
    const mail = renderPage(en, { phase: 'second-factor', action: '/t', lang: 'en', codeFrom: 'mail' });
    expect(forms(mail)).toBe(1);
    expect(mail).not.toContain(labels.useRecovery);
  });

  it('asks for the code of the mail or the app, and offers to remember the device, unticked', () => {
    const [app, mail] = (['app', 'mail'] as const).map((codeFrom) => renderPage(en, { phase: 'second-factor', action: '/t', lang: 'en', codeFrom }));
    expect(mail).toContain(escapeHtml(labels.mailIntro));
    expect(mail).not.toContain(escapeHtml(labels.codeHint));
    for (const html of [app, mail]) {
      expect(html).toContain('<input name="remember" type="checkbox" value="yes">');
      expect(html).toContain(escapeHtml(en.auth.mfaChallenge.rememberHint));
    }
  });

  it('shows in every field what belongs there', () => {
    const fields = (html: string) => [...html.matchAll(/<input name="(\w+)"(?! type="checkbox")[^>]*>/g)].map(([input, name]) => `${name}: ${/placeholder="([^"]*)"/.exec(input)?.[1]}`);
    const { mfaChallenge } = en.auth;
    const { connect } = en.assistant;
    expect(fields(page('signed-out'))).toEqual([`identifier: ${connect.identifierPlaceholder}`, `password: ${connect.passwordPlaceholder}`]);
    expect(fields(page('second-factor'))).toEqual(['code: undefined', `code: ${mfaChallenge.recoveryPlaceholder}`]);
    expect(fields(renderPage(en, { phase: 'second-factor', action: '/t', lang: 'en', codeFrom: 'mail' }))).toEqual([`code: ${mfaChallenge.recoveryPlaceholder}`]);
    expect(fields(page('locked'))).toEqual([`vault: ${connect.passwordPlaceholder}`]);
  });

  it('says what a recovery code does before one is entered', () => {
    expect(page('second-factor')).toContain(escapeHtml(labels.codeHint));
  });

  it('loads nothing from outside and shows errors as alerts', () => {
    const html = page('signed-out', { message: labels.failed });
    expect(html).not.toMatch(/<script|<link|<img/);
    // Fonts and pictures are baked in; everything else would leave the device
    for (const [, target] of html.matchAll(/url\("([^"]{0,5})/g)) expect(target).toBe('data:');
    expect(html).toContain('role="alert"');
  });

  it('shows an expired link without a form', () => {
    const html = renderExpired(en, 'de');
    expect(html).not.toContain('<form');
    expect(html).toContain(labels.expired);
    expect(html).toContain('lang="de"');
  });
});

describe('sign-in link over HTTP', () => {
  let link: ConnectLink | null = null;
  afterEach(() => link?.close());

  const open = async (signIn?: Session['signIn']) => {
    const session = new Session({ base: new URL('http://localhost'), jar: new CookieJar(), onUnauthorized: null });
    session.signIn = signIn ?? (async () => (session.phase = 'locked'));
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

  it('says how long to wait after too many wrong passwords, and stays open for it', async () => {
    const url = await open(async () => { throw new SessionError('wait', 'tooManyPasswords'); });
    for (let index = 0; index < 9; index += 1) {
      const response = await post(url, new URL(url).origin);
      expect(response.status).toBe(429);
      expect(await response.text()).toContain(escapeHtml(en.auth.errors.tooManyPasswords));
    }
  });

  it.each(['tooManyCodes', 'tooManyCodesAccount'] as const)('says the same for codes, with its own time for the whole account (%s)', async (reason) => {
    const url = await open(async () => { throw new SessionError('wait', reason); });
    const response = await post(url, new URL(url).origin);
    expect([response.status, (await response.text()).includes(escapeHtml(en.auth.errors[reason]))]).toEqual([429, true]);
  });

  it('refuses other and hidden origins', async () => {
    const url = await open();
    expect((await post(url, 'https://example.test')).status).toBe(403);
    expect((await post(url, 'null')).status).toBe(403);
  });
});
