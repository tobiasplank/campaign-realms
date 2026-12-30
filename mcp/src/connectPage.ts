/**
 * Local sign-in page of the MCP server (plan
 * 20261215_plan_claude_mcp_server.md, M1). The server talks to Claude over
 * stdio and has no terminal, and credentials must never pass through the
 * model. So it serves a small page on 127.0.0.1 behind a one-time token:
 * the member signs in, confirms the second factor and unlocks the vault in
 * their own browser. The keys stay in this process; only a
 * device the member had remembered is stored (deviceSecret.ts).
 *
 * Guards: loopback only, exact Host header (no DNS rebinding), a random
 * token in the path compared in constant time, an Origin check on posts,
 * a strict CSP without any outside source (fonts and pictures are data URIs), at most a few failed tries.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { loadTranslations, type Locale } from '../../src/i18n';
import type { TranslationDictionary } from '../../src/i18n/en';
import { localeFromAcceptLanguage } from '../../src/i18n/negotiate';
import { SEAL, SEAL_VIEW_BOX, sealBody } from '../../src/lib/brand/seal';
import { ICONS } from '../../src/lib/icons/registry.generated';
import { CONNECT_STYLE } from './connectStyle';
import { SessionError, type Session, type SessionPhase } from './session';

const BODY_MAX = 4096;
const FAILURES_MAX = 8;
const LOCALES: readonly Locale[] = ['en', 'de'];

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);

type Texts = Pick<TranslationDictionary, 'assistant' | 'auth' | 'nav'>;

interface PageState {
  phase: SessionPhase;
  /** Path the form posts to */
  action: string;
  lang: Locale;
  /** What went wrong, above the form */
  message?: string;
  /** The account asks for a second factor, so the code is a step of its own */
  withCode?: boolean;
  codeFrom?: Session['codeFrom'];
}

const seal = `<svg viewBox="${SEAL_VIEW_BOX}" width="48" height="48" aria-hidden="true">${sealBody(SEAL, { wax: 'var(--wax)', shade: 'var(--wax-shade)', shine: 'var(--wax-shine)', mark: 'var(--wax-mark)' })}</svg>`;
const icon = (name: 'check', size: number): string =>
  `<svg viewBox="${ICONS[name].viewBox}" width="${size}" height="${size}" aria-hidden="true">${ICONS[name].body}</svg>`;

/** Every page has the same frame: painting, wordmark and card */
function documentOf(texts: Texts, lang: Locale, title: string, body: string): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(`${title} | ${texts.nav.brand}`)}</title>
<style>${CONNECT_STYLE}</style></head>
<body><div class="page"><figure class="scene"><figcaption>${escapeHtml(texts.auth.scenes['auth-tavern'])}</figcaption></figure>
<div class="side"><div class="brand">${seal}${escapeHtml(texts.nav.brand)}</div>
<main><h1>${escapeHtml(title)}</h1>${body}</main></div></div></body></html>`;
}

/** The reason in the page's language, for those that say more than "check your entries" */
function reasonText({ auth: { errors, code } }: Texts, reason: string | null): string | undefined {
  const known: Record<string, string> = {
    tooManyPasswords: errors.tooManyPasswords, tooManyPasswordsAccount: errors.tooManyPasswordsAccount, tooManyCodes: errors.tooManyCodes, tooManyCodesAccount: errors.tooManyCodesAccount,
    tooManyMails: errors.tooManyMails, codeMailFailed: errors.codeMailFailed, tryLater: errors.tryLater, spent: code.spent, gone: code.gone,
  };
  return reason && Object.hasOwn(known, reason) ? known[reason] : undefined;
}

const alertOf = (message: string | undefined): string => (message ? `<p role="alert">${escapeHtml(message)}</p>` : '');

/** A link that opens nothing (any more): says so, without a form */
export const renderExpired = (texts: Texts, lang: Locale): string => documentOf(texts, lang, texts.assistant.connect.title, alertOf(texts.assistant.connect.expired));

/** The form for the session's current step */
export function renderPage(texts: Texts, { phase, action, lang, message, codeFrom = 'app', withCode = phase === 'second-factor' }: PageState): string {
  const labels = texts.assistant.connect;
  const order: SessionPhase[] = withCode ? ['signed-out', 'second-factor', 'locked'] : ['signed-out', 'locked'];
  const names: Record<SessionPhase, string> = { 'signed-out': labels.steps.signIn, 'second-factor': labels.steps.code, locked: labels.steps.vault, ready: '' };
  const now = phase === 'ready' ? order.length : order.indexOf(phase);
  const steps = order
    .map((step, index) => `<li${index === now ? ' aria-current="step"' : index < now ? ' class="done"' : ''}><span>${index < now ? icon('check', 16) : index + 1}</span>${escapeHtml(names[step])}</li>`)
    .join('');
  const field = (name: string, label: string, type: string, autocomplete: string, placeholder: string, more = '') =>
    `<label>${escapeHtml(label)}<input name="${name}" type="${type}" autocomplete="${autocomplete}" placeholder="${escapeHtml(placeholder)}" required${more}></label>`;
  // The same examples as in the app
  const { login, mfaChallenge } = texts.auth;
  const codeLook = ' autofocus class="code" autocapitalize="characters" spellcheck="false"';
  const form = (fields: string, button: string) => `<form method="post" action="${action}">${fields}<button type="submit">${escapeHtml(button)}</button></form>`;
  const why = (text: string) => `<section class="why"><h2>${escapeHtml(labels.whyHeading)}</h2><p>${escapeHtml(text)}</p></section>`;
  const page = (title: string, intro: string, rest: string) => documentOf(texts, lang, title, `<ol class="steps">${steps}</ol><p class="intro">${escapeHtml(intro)}</p>${alertOf(message)}${rest}`);

  if (phase === 'ready') return page(labels.doneTitle, labels.done, '');
  if (phase === 'second-factor')
    return page(
      labels.title,
      codeFrom === 'mail' ? labels.mailIntro : labels.codeIntro,
      form(
        `${field('code', codeFrom === 'mail' ? labels.mailCode : labels.code, 'text', 'one-time-code', codeFrom === 'mail' ? mfaChallenge.recoveryPlaceholder : mfaChallenge.totpPlaceholder, codeLook)}<p class="hint">${escapeHtml(codeFrom === 'mail' ? mfaChallenge.notArrived : labels.codeHint)}</p>` +
          `<label class="tick"><input name="remember" type="checkbox" value="yes"><span>${escapeHtml(mfaChallenge.remember)}<small>${escapeHtml(mfaChallenge.rememberHint)}</small></span></label>`,
        labels.confirm,
      ) + why(labels.whyPassword),
    );
  if (phase === 'locked') return page(labels.title, labels.vaultIntro, form(field('vault', labels.vaultPassword, 'password', 'current-password', login.passwordPlaceholder, ' autofocus'), labels.unlock) + why(labels.whyVault));
  return page(labels.title, labels.intro, form(field('identifier', labels.identifier, 'text', 'username', login.identifierPlaceholder, ' autofocus') + field('password', labels.password, 'password', 'current-password', login.passwordPlaceholder), labels.signIn) + why(labels.whyPassword));
}

const sameToken = (given: string, token: string): boolean => {
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
};

async function readForm(request: IncomingMessage): Promise<URLSearchParams | null> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > BODY_MAX) return null;
    chunks.push(buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

export interface ConnectLink {
  url: string;
  close(): void;
}

/** Starts the page on a free loopback port; it closes itself once the session is ready */
export async function openConnectPage(session: Session): Promise<ConnectLink> {
  const token = randomBytes(24).toString('base64url');
  let failures = 0;
  let withCode = false;
  let server: Server | null = null;
  let port = 0;

  const send = (response: ServerResponse, status: number, html: string) => {
    response.writeHead(status, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'x-frame-options': 'DENY',
      // Not 'no-referrer': browsers then post the form with "Origin: null", which the Origin check refuses
      'referrer-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
    });
    response.end(html);
  };

  const handler = async (request: IncomingMessage, response: ServerResponse) => {
    const lang = localeFromAcceptLanguage(request.headers['accept-language'] ?? null, LOCALES) ?? 'en';
    const texts = await loadTranslations(lang);
    const path = `/${token}`;
    const page = (message?: string) => {
      if (session.phase === 'second-factor') withCode = true;
      return renderPage(texts, { phase: session.phase, action: path, lang, message, withCode, codeFrom: session.codeFrom });
    };
    const hostOk = request.headers.host === `127.0.0.1:${port}`;
    const tokenOk = typeof request.url === 'string' && sameToken(request.url, path);
    if (!hostOk || !tokenOk || failures >= FAILURES_MAX) return send(response, 403, renderExpired(texts, lang));
    if (request.method === 'GET') return send(response, 200, page());
    if (request.method !== 'POST') return send(response, 405, page());
    const origin = request.headers.origin;
    if (origin !== undefined && origin !== `http://127.0.0.1:${port}`) return send(response, 403, renderExpired(texts, lang));
    const form = await readForm(request);
    try {
      if (!form) throw new Error('too large');
      if (session.phase === 'second-factor') await session.secondFactor(form.get('code') ?? '', form.get('remember') === 'yes');
      else if (session.phase === 'locked') await session.unlock(form.get('vault') ?? '');
      else if (session.phase === 'signed-out') {
        withCode = false;
        await session.signIn(form.get('identifier') ?? '', form.get('password') ?? '');
      }
      send(response, 200, page());
      if (session.phase === 'ready') setTimeout(() => server?.close(), 1000);
    } catch (err) {
      const said = err instanceof SessionError ? reasonText(texts, err.reason) : undefined;
      if (err instanceof SessionError && err.code === 'wait') return send(response, 429, page(said ?? texts.auth.errors.rateLimited));
      failures += 1;
      send(response, 400, page(said ?? texts.assistant.connect.failed));
    }
  };

  server = createServer((request, response) => {
    void handler(request, response).catch(() => {
      response.writeHead(500);
      response.end();
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  port = typeof address === 'object' && address ? address.port : 0;
  return { url: `http://127.0.0.1:${port}/${token}`, close: () => server?.close() };
}
