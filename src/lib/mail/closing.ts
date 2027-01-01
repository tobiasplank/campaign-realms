/**
 * Mail to the platform admins when the deletion of an account is behind its
 * deadlines (plan documentation/20261225_plan_account_deletion.md, section 9).
 * It says what kind of trouble there is and names nobody.
 */
import { translate, type Locale } from '../../i18n';
import type { ClosingAlarm } from '../closing/alarms';
import type { MailLook } from './colors';
import { mailDocument } from './layout';
import type { Mail } from './send';

export interface ClosingAlarmData {
  to: string;
  locale: Locale;
  look: MailLook;
  alarms: readonly ClosingAlarm[];
  /** Day, kinds of trouble and admin: the same mail at most once a day */
  key: string;
}

export function closingAlarmMail({ to, locale, look, alarms, key }: ClosingAlarmData): Mail {
  const text = (name: string) => translate(locale, `closing.alarm.${name}`);
  const paragraphs = [text('text'), ...alarms.map(text)];
  const content = { heading: text('heading'), footer: text('footer') };
  return {
    to,
    subject: content.heading,
    text: [...paragraphs, content.footer].join('\n\n'),
    html: mailDocument({ look, locale, ...content, paragraphs }),
    wax: look.wax,
    idempotencyKey: `closing-alarm-${key}`,
  };
}
