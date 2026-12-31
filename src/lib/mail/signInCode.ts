/**
 * The mail with the code to sign in (or to confirm a signed-in member once
 * more). It says which device asked and what to do when it wasn't the owner,
 * so a sign-in with a code needs no second mail about a new device.
 */
import { translate, type Locale } from '../../i18n';
import { showCode } from '../auth/signInCode';
import type { MailLook } from './colors';
import { escapeHtml, mailDocument } from './layout';
import { formatMoment } from './security';
import type { Mail } from './send';

export interface SignInCodeData {
  to: string;
  locale: Locale;
  look: MailLook;
  origin: string;
  at: Date;
  /** Browser and system, null when unknown */
  device: string | null;
  code: string;
  /** A signed-in member confirms once more */
  confirms: boolean;
}

export function signInCodeMail({ to, locale, look, origin, at, device, code, confirms }: SignInCodeData): Mail {
  const params = { time: formatMoment(at, locale), device: device ?? translate(locale, 'mails.unknownDevice') };
  const text = (key: string) => translate(locale, `mails.signInCode.${key}`, params);
  const heading = text(confirms ? 'headingConfirm' : 'heading');
  const first = text(confirms ? 'textConfirm' : 'text');
  const rest = [text(confirms ? 'moreConfirm' : 'more'), text(confirms ? 'strangerConfirm' : 'stranger')];
  const button = translate(locale, 'mails.resetButton');
  const href = new URL('/login/forgot', origin).href;
  const footer = translate(locale, 'mails.securityFooter');
  return {
    to,
    subject: heading,
    text: [first, showCode(code), ...rest, `${button}: ${href}`, footer].join('\n\n'),
    html: mailDocument({ look, locale, heading, paragraphs: [first, ...rest], code: showCode(code), button: { label: button, href: escapeHtml(href), hint: translate(locale, 'mails.linkHint') }, footer }),
    wax: look.wax,
    idempotencyKey: `code-${crypto.randomUUID()}`,
  };
}
