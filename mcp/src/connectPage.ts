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
import { formatMessage } from '../../src/lib/ui/format';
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
  codeFrom?: Session['codeFrom'];
}

const seal = `<svg viewBox="${SEAL_VIEW_BOX}" width="48" height="48" aria-hidden="true">${sealBody(SEAL, { wax: 'var(--wax)', shade: 'var(--wax-shade)', shine: 'var(--wax-shine)', mark: 'var(--wax-mark)' })}</svg>`;

/** Every page has the same frame: painting, name and title */
function documentOf(texts: Texts, lang: Locale, title: string, body: string): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(`${title} | ${texts.nav.brand}`)}</title>
<style>${CONNECT_STYLE}</style></head>
<body><div class="scene"></div><div class="page"><div class="brand">${seal}${escapeHtml(texts.nav.brand)}</div>
<header><h1>${escapeHtml(texts.assistant.connect.title)}</h1><p>${escapeHtml(texts.assistant.connect.subline)}</p></header>
<main>${body}</main></div></body></html>`;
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

/** What there is to say when nothing is left to enter */
const notice = (title: string, text: string, role = ''): string => `<div class="done"${role}><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p></div>`;

/** A link that opens nothing (any more): says so, without a form */
export const renderExpired = (texts: Texts, lang: Locale): string =>
  documentOf(texts, lang, texts.assistant.connect.title, notice(texts.assistant.connect.expiredTitle, texts.assistant.connect.expired, ' role="status"'));

/** The steps in their order; a remembered device skips the code */
const STEPS = ['signed-out', 'second-factor', 'locked'] as const satisfies readonly SessionPhase[];

/** The form for the session's current step */
export function renderPage(texts: Texts, { phase, action, lang, message, codeFrom = 'app' }: PageState): string {
  const labels = texts.assistant.connect;
  if (phase === 'ready') return documentOf(texts, lang, labels.doneTitle, notice(labels.doneTitle, labels.done, ' role="status"'));
  const names = { 'signed-out': labels.steps.signIn, 'second-factor': labels.steps.code, locked: labels.steps.vault };
  const step = formatMessage(labels.step, { number: STEPS.indexOf(phase) + 1, total: STEPS.length, name: names[phase] });
  const field = (name: string, label: string, type: string, autocomplete: string, placeholder: string, more = '') =>
    `<label>${escapeHtml(label)}<input name="${name}" type="${type}" autocomplete="${autocomplete}"${placeholder && ` placeholder="${escapeHtml(placeholder)}"`} required${more}></label>`;
  // The same examples as in the app
  const { login, mfaChallenge } = texts.auth;
  const hint = (text: string) => `<p class="hint">${escapeHtml(text)}</p>`;
  const form = (fields: string, button: string) => `<form method="post" action="${action}">${fields}<button type="submit">${escapeHtml(button)}</button></form>`;
  const page = (intro: string, forms: string, why: string) =>
    documentOf(
      texts, lang, labels.title,
      `<div class="steps"><p class="step">${escapeHtml(step)}</p><p>${escapeHtml(intro)}</p>${alertOf(message)}${forms}</div><section class="why"><h2>${escapeHtml(labels.whyHeading)}</h2><p>${escapeHtml(why)}</p></section>`,
    );

  if (phase === 'second-factor') {
    const letters = ' class="code" autocapitalize="characters" spellcheck="false"';
    const remember = `<label class="tick"><input name="remember" type="checkbox" value="yes"><span>${escapeHtml(mfaChallenge.remember)}<small>${escapeHtml(mfaChallenge.rememberHint)}</small></span></label>`;
    if (codeFrom === 'mail') {
      return page(labels.mailIntro, form(field('code', labels.mailCode, 'text', 'one-time-code', mfaChallenge.recoveryPlaceholder, ` autofocus${letters}`) + hint(mfaChallenge.notArrived) + remember, labels.confirm), labels.whyPassword);
    }
    // Without scripts, a fold swaps the two ways to confirm; each is a form of its own
    const app = form(field('code', labels.code, 'text', 'one-time-code', '', ' autofocus class="code places" inputmode="numeric" spellcheck="false"') + remember, labels.confirm);
    const recovery = form(field('code', mfaChallenge.recoveryLabel, 'text', 'off', mfaChallenge.recoveryPlaceholder, letters) + hint(labels.codeHint) + remember, labels.confirm);
    const other = `<details class="other"><summary><span class="hidden">${escapeHtml(labels.useRecovery)}</span><span class="shown">${escapeHtml(mfaChallenge.useTotpPrompt)}</span></summary>${recovery}</details>`;
    return page(labels.codeIntro, `<div class="first">${app}</div>${other}`, labels.whyPassword);
  }
  if (phase === 'locked') return page(labels.vaultIntro, form(field('vault', labels.vaultPassword, 'password', 'current-password', login.passwordPlaceholder, ' autofocus'), labels.unlock), labels.whyVault);
  return page(labels.intro, form(field('identifier', labels.identifier, 'text', 'username', login.identifierPlaceholder, ' autofocus') + field('password', labels.password, 'password', 'current-password', login.passwordPlaceholder), labels.signIn), labels.whyPassword);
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
    const page = (message?: string) => renderPage(texts, { phase: session.phase, action: path, lang, message, codeFrom: session.codeFrom });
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
