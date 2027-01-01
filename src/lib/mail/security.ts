/**
 * Mails about the security of an account: a new device, a changed address,
 * the second factor and the vault. They tell what happened and what to do
 * when it wasn't the owner; no codes, keys or IP addresses. A login
 * password the member changes has its own mail from the sign-in service (authTemplates.ts).
 * Routes send them without waiting (`void`): a mail that fails is logged and
 * never undoes what the member did.
 */
import type { User } from '@supabase/supabase-js';
import { translate, type Locale } from '../../i18n';
import { mailLocale } from './crownRequest';
import { mailLook, type MailLook } from './colors';
import { escapeHtml, mailDocument } from './layout';
import { sendMail, type Mail } from './send';

/** What happened, and where the button leads when it wasn't the owner */
const SECURITY_MAILS = {
  newDevice: 'reset',
  /** Goes to the old and the new address; the old one can't reset anything any more */
  emailChanged: 'contact',
  mfaOn: 'reset',
  mfaOff: 'reset',
  /** The old authenticator app was taken off to set up another */
  mfaReplaced: 'reset',
  /** Signed in with a recovery code, which turns the second factor off */
  mfaRecovered: 'reset',
  /** A recovery code confirmed a new password; the second factor stays */
  recoveryCodeUsed: 'reset',
  /** Set by the server, about which the sign-in service sends nothing itself */
  passwordChanged: 'reset',
  vaultPassword: 'reset',
  recoverySeed: 'reset',
  /** The deletion of the account was asked for; signing in until `until` keeps it */
  accountClosing: 'signIn',
  /** Somebody signed in in time */
  accountKept: 'reset',
} as const;

export type SecurityMailKind = keyof typeof SECURITY_MAILS;
export const SECURITY_MAIL_KINDS = Object.keys(SECURITY_MAILS) as SecurityMailKind[];

const BUTTON_PATHS = { reset: '/login/forgot', contact: '/imprint', signIn: '/login' } as const;

export interface SecurityMailData {
  to: string;
  locale: Locale;
  look: MailLook;
  origin: string;
  at: Date;
  /** `newDevice`: browser and system, null when unknown */
  device?: string | null;
  /** `emailChanged` */
  oldEmail?: string;
  newEmail?: string;
  /** `accountClosing`: when it is deleted */
  until?: Date;
}

/** Day and time with the time zone's name, since the server doesn't know the reader's */
export const formatMoment = (at: Date, locale: Locale): string =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin', timeZoneName: 'short' }).format(at);

export function securityMail(kind: SecurityMailKind, data: SecurityMailData): Mail {
  const params = {
    email: data.to,
    time: formatMoment(data.at, data.locale),
    device: data.device ?? translate(data.locale, 'mails.unknownDevice'),
    oldEmail: data.oldEmail ?? '',
    newEmail: data.newEmail ?? '',
    until: data.until ? formatMoment(data.until, data.locale) : '',
  };
  const text = (key: string) => translate(data.locale, `mails.${kind}.${key}`, params);
  const target = SECURITY_MAILS[kind];
  const button = translate(data.locale, `mails.${target}Button`);
  const href = new URL(BUTTON_PATHS[target], data.origin).href;
  const paragraphs = [text('text'), text('more')];
  const footer = translate(data.locale, 'mails.securityFooter');
  return {
    to: data.to,
    subject: text('heading'),
    text: [...paragraphs, `${button}: ${href}`, footer].join('\n\n'),
    html: mailDocument({ look: data.look, locale: data.locale, heading: text('heading'), paragraphs, button: { label: button, href: escapeHtml(href), hint: translate(data.locale, 'mails.linkHint') }, footer }),
    wax: data.look.wax,
    idempotencyKey: `security-${crypto.randomUUID()}`,
  };
}

/** Tells the account's address (or `to`) what happened, in the account's language */
export async function sendSecurityMail(
  user: Pick<User, 'email' | 'user_metadata'>,
  kind: SecurityMailKind,
  { to = user.email, ...data }: Pick<SecurityMailData, 'origin' | 'device' | 'oldEmail' | 'newEmail' | 'until'> & { to?: string },
): Promise<void> {
  if (to) await sendMail(securityMail(kind, { ...data, to, locale: mailLocale(user.user_metadata), look: mailLook(user.user_metadata), at: new Date() }));
}
