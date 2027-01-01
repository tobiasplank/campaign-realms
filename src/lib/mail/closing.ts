/**
 * Mail to the platform admins when the deletion of an account is behind its
 * deadlines (plan documentation/20261225_plan_account_deletion.md, section 9).
 * It says what kind of trouble there is and names nobody. And the mail when
 * the nightly backup stays away.
 */
import { translate, type Locale } from '../../i18n';
import type { ClosingAlarm } from '../closing/alarms';
import type { MissingBackup } from '../closing/backup';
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
  return adminMail({ to, locale, look }, text('heading'), paragraphs, `closing-alarm-${key}`);
}

export type BackupAlarmData = Omit<ClosingAlarmData, 'alarms'> & { missing: MissingBackup };

export function backupAlarmMail({ to, locale, look, missing, key }: BackupAlarmData): Mail {
  const date = (at: string) => new Date(at).toLocaleDateString(locale, { dateStyle: 'long', timeZone: 'UTC' });
  const text = (name: string) => translate(locale, `closing.backup.${name}`, { since: date(missing.since), gone: date(missing.gone) });
  return adminMail({ to, locale, look }, text('heading'), [text('text'), text(missing.over ? 'over' : 'goes'), text('todo')], `backup-alarm-${key}`);
}

function adminMail({ to, locale, look }: Pick<ClosingAlarmData, 'to' | 'locale' | 'look'>, heading: string, paragraphs: string[], idempotencyKey: string): Mail {
  const footer = translate(locale, 'closing.alarm.footer');
  return {
    to,
    subject: heading,
    text: [...paragraphs, footer].join('\n\n'),
    html: mailDocument({ look, locale, heading, footer, paragraphs }),
    wax: look.wax,
    idempotencyKey,
  };
}
