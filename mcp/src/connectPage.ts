/**
 * Local sign-in page of the MCP server (plan
 * 20261215_plan_claude_mcp_server.md, M1). The server talks to Claude over
 * stdio and has no terminal, and credentials must never pass through the
 * model. So it serves a small page on 127.0.0.1 behind a one-time token:
 * the member signs in, confirms the second factor and unlocks the vault in
 * their own browser. Nothing is stored; the keys stay in this process.
 *
 * Guards: loopback only, exact Host header (no DNS rebinding), a random
 * token in the path compared in constant time, an Origin check on posts,
 * a strict CSP without any outside source, at most a few failed tries.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { loadTranslations, type Locale } from '../../src/i18n';
import type { TranslationDictionary } from '../../src/i18n/en';
import { localeFromAcceptLanguage } from '../../src/i18n/negotiate';
import type { Session, SessionPhase } from './session';

const BODY_MAX = 4096;
const FAILURES_MAX = 8;
const LOCALES: readonly Locale[] = ['en', 'de'];

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);

type Labels = TranslationDictionary['assistant']['connect'];

/** The form for the session's current step */
export function renderPage(labels: Labels, phase: SessionPhase, action: string, lang: Locale, message: string | null): string {
  const field = (name: string, label: string, type: string, autocomplete: string) =>
    `<label>${escapeHtml(label)}<input name="${name}" type="${type}" autocomplete="${autocomplete}" required></label>`;
  const form = (fields: string, button: string) => `<form method="post" action="${action}">${fields}<button type="submit">${escapeHtml(button)}</button></form>`;
  const body =
    phase === 'ready'
      ? `<p>${escapeHtml(labels.done)}</p>`
      : phase === 'second-factor'
        ? form(field('code', labels.code, 'text', 'one-time-code'), labels.confirm)
        : phase === 'locked'
          ? form(field('vault', labels.vaultPassword, 'password', 'current-password'), labels.unlock)
          : form(field('identifier', labels.identifier, 'text', 'username') + field('password', labels.password, 'password', 'current-password'), labels.signIn);
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(labels.title)}</title>
<style>:root{color-scheme:light dark;font-family:system-ui,sans-serif}body{max-width:28rem;margin:3rem auto;padding:0 1rem;line-height:1.5}label{display:grid;gap:.25rem;margin:0 0 1rem}input{font:inherit;padding:.5rem}button{font:inherit;padding:.5rem 1rem}[role=alert]{font-weight:600}</style></head>
<body><main><h1>${escapeHtml(labels.title)}</h1><p>${escapeHtml(labels.intro)}</p>${message ? `<p role="alert">${escapeHtml(message)}</p>` : ''}${body}</main></body></html>`;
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
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'x-frame-options': 'DENY',
      // Not 'no-referrer': browsers then post the form with "Origin: null", which the Origin check refuses
      'referrer-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
    });
    response.end(html);
  };

  const handler = async (request: IncomingMessage, response: ServerResponse) => {
    const lang = localeFromAcceptLanguage(request.headers['accept-language'] ?? null, LOCALES) ?? 'en';
    const labels = (await loadTranslations(lang)).assistant.connect;
    const path = `/${token}`;
    const hostOk = request.headers.host === `127.0.0.1:${port}`;
    const tokenOk = typeof request.url === 'string' && sameToken(request.url, path);
    if (!hostOk || !tokenOk || failures >= FAILURES_MAX) return send(response, 403, renderPage(labels, 'signed-out', path, lang, labels.expired).replace(/<form[\s\S]*<\/form>/, ''));
    if (request.method === 'GET') return send(response, 200, renderPage(labels, session.phase, path, lang, null));
    if (request.method !== 'POST') return send(response, 405, renderPage(labels, session.phase, path, lang, null));
    const origin = request.headers.origin;
    if (origin !== undefined && origin !== `http://127.0.0.1:${port}`) return send(response, 403, renderPage(labels, session.phase, path, lang, labels.expired));
    const form = await readForm(request);
    try {
      if (!form) throw new Error('too large');
      if (session.phase === 'second-factor') await session.secondFactor(form.get('code') ?? '');
      else if (session.phase === 'locked') await session.unlock(form.get('vault') ?? '');
      else if (session.phase === 'signed-out') await session.signIn(form.get('identifier') ?? '', form.get('password') ?? '');
      send(response, 200, renderPage(labels, session.phase, path, lang, null));
      if (session.phase === 'ready') setTimeout(() => server?.close(), 1000);
    } catch {
      failures += 1;
      send(response, 400, renderPage(labels, session.phase, path, lang, labels.failed));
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
