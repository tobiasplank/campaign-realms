/**
 * The mail to an owner whose crown a DM asks for (plan
 * documentation/20261221_plan_next_stage/03_roles.md, section 4). It names
 * the campaign's title, the DM, the deadline and a link, and nothing else of
 * the campaign ([SEC-1]). Its look comes from layout.ts.
 */
import type { User } from '@supabase/supabase-js';
import { translate, type Locale } from '../../i18n';
import { formatDeadline } from '../campaign/crowns';
import { readUserPreferences } from '../preferences';
import type { MailLook } from './colors';
import { escapeHtml, mailDocument } from './layout';
import type { Mail } from './send';

/** The language an account reads mails in: its own choice, then the language of its auth mails */
export function mailLocale(metadata: User['user_metadata']): Locale {
  const chosen = readUserPreferences(metadata).language;
  if (chosen === 'de' || chosen === 'en') return chosen;
  return metadata.locale === 'de' ? 'de' : 'en';
}

/** Titles and names stay on one line of the subject */
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

export interface CrownMailData {
  requestId: string;
  to: string;
  locale: Locale;
  look: MailLook;
  ownerName: string;
  requesterName: string;
  title: string;
  absentDays: number;
  dueAt: string;
  /** Absolute link to the campaign */
  link: string;
}

export function crownRequestMail(data: CrownMailData): Mail {
  const params = {
    owner: oneLine(data.ownerName),
    requester: oneLine(data.requesterName),
    campaign: oneLine(data.title),
    days: data.absentDays,
    date: formatDeadline(data.dueAt, data.locale),
  };
  const line = (key: string) => translate(data.locale, `crowns.mail.${key}`, params);
  const paragraphs = [line('greeting'), line('reason'), line('answer')];
  return {
    to: data.to,
    subject: line('subject'),
    text: [...paragraphs, `${line('button')}: ${data.link}`, line('footer')].join('\n\n'),
    html: mailDocument({
      look: data.look,
      locale: data.locale,
      heading: line('heading'),
      paragraphs,
      button: { label: line('button'), href: escapeHtml(data.link), hint: translate(data.locale, 'mails.linkHint') },
      footer: line('footer'),
    }),
    wax: data.look.wax,
    idempotencyKey: `crown-request-${data.requestId}`,
  };
}
