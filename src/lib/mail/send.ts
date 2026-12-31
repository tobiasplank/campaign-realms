/**
 * Mails the application sends itself (plan
 * documentation/20261221_plan_next_stage/03_roles.md, phase 3). Account mails
 * come from Supabase Auth; this is for the few that no auth event triggers.
 * Server only.
 *
 * Configuration (server environment):
 *   RESEND_API_KEY   a key that may only send
 *   MAIL_FROM        sender, e.g. "Campaign Realms <no-reply@example.org>"
 * Without a key the development server hands mails to the local Supabase
 * stack's test inbox; anywhere else sending fails, and callers say so.
 */
import { logApiError } from '../api/errors';
import { MAIL_SEAL_CID } from './seal';
import { sealPicture } from './sealPicture';

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Wax of its seal (`MailLook`) */
  wax: string;
  /** The same key never sends twice */
  idempotencyKey: string;
}

export interface MailConfig {
  apiKey: string;
  from: string;
  /** Test inbox of the local stack, only in development */
  inbox: string | null;
}

const RESEND_URL = 'https://api.resend.com/emails';
const LOCAL_INBOX = 'http://127.0.0.1:54324/api/v1/send';
const TIMEOUT_MS = 10_000;

const setting = (name: 'RESEND_API_KEY' | 'MAIL_FROM'): string => {
  const runtime = typeof process !== 'undefined' ? process.env[name] : undefined;
  const value: unknown = runtime || import.meta.env[name];
  return typeof value === 'string' ? value.trim() : '';
};

export const mailConfig = (): MailConfig => ({ apiKey: setting('RESEND_API_KEY'), from: setting('MAIL_FROM'), inbox: import.meta.env.DEV ? LOCAL_INBOX : null });

/** The request that sends `mail` with its seal (base64), null when mails aren't set up */
export function mailRequest(mail: Mail, config: MailConfig, seal: string): { url: string; init: RequestInit } | null {
  if (config.apiKey && config.from) {
    return {
      url: RESEND_URL,
      init: {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': mail.idempotencyKey },
        body: JSON.stringify({ from: config.from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text, attachments: [{ content: seal, filename: 'seal.png', content_type: 'image/png', content_id: MAIL_SEAL_CID }] }),
      },
    };
  }
  if (!config.inbox) return null;
  return {
    url: config.inbox,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ From: { Email: 'app@example.test', Name: 'Campaign Realms' }, To: [{ Email: mail.to }], Subject: mail.subject, HTML: mail.html, Text: mail.text, Attachments: [{ Content: seal, Filename: 'seal.png', ContentType: 'image/png', ContentID: MAIL_SEAL_CID }] }),
    },
  };
}

/** Sends the mail; false when it was not accepted. Logs codes only, never the address or the text. */
export async function sendMail(mail: Mail, config: MailConfig = mailConfig(), fetcher: typeof fetch = fetch): Promise<boolean> {
  const request = mailRequest(mail, config, await sealPicture(mail.wax));
  if (!request) {
    logApiError('mail', 'Sending is not configured', { code: 'missing_config' });
    return false;
  }
  try {
    const response = await fetcher(request.url, { ...request.init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) logApiError('mail', 'The mail was refused', { status: response.status });
    return response.ok;
  } catch (err) {
    logApiError('mail', 'Sending failed', err);
    return false;
  }
}
