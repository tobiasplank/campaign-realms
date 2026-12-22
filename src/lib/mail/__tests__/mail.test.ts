// Mails the application sends itself (plan documentation/20261221_plan_next_stage/03_roles.md, phase 3)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_MAIL_NAMES, authTemplate } from '../authTemplates';
import { crownRequestMail, mailLocale, type CrownMailData } from '../crownRequest';
import { mailRequest, sendMail, type MailConfig } from '../send';

const data: CrownMailData = {
  requestId: 'r1',
  to: 'owner@example.test',
  locale: 'de',
  ownerName: 'Jonas',
  requesterName: 'Lena',
  title: 'Die Mark der Eichen',
  absentDays: 30,
  dueAt: '2026-12-29T22:59:00Z',
  link: 'https://realm.example.test/campaigns/abc',
};
const resend: MailConfig = { apiKey: 'key', from: 'Realm <no-reply@example.test>', inbox: null };

afterEach(() => vi.restoreAllMocks());

describe('crownRequestMail', () => {
  it('names campaign, DM, deadline and link in the language of the owner', () => {
    const mail = crownRequestMail(data);
    expect(mail.subject).toBe('Lena bittet um die Krone von „Die Mark der Eichen“');
    expect(mail.text).toContain('seit 30 Tagen');
    expect(mail.text).toContain('bis zum 29. Dezember 2026');
    expect(mail.text).toContain(data.link);
    expect(mail.html).toContain(`href="${data.link}"`);
    expect(crownRequestMail({ ...data, locale: 'en' }).subject).toBe('Lena asks for the crown of "Die Mark der Eichen"');
  });

  it('never passes names or titles on as markup or extra subject lines', () => {
    const mail = crownRequestMail({ ...data, title: '<b>Mark</b>\r\nBcc: x@example.test', requesterName: '<script>' });
    expect(mail.html).not.toContain('<b>');
    expect(mail.html).not.toContain('<script>');
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });
});

describe('mailLocale', () => {
  it('takes the chosen language, then the one of the auth mails, then English', () => {
    expect(mailLocale({ language: 'en', locale: 'de' })).toBe('en');
    expect(mailLocale({ language: 'system', locale: 'de' })).toBe('de');
    expect(mailLocale({ locale: 'fr' })).toBe('en');
    expect(mailLocale({})).toBe('en');
  });
});

describe('sending', () => {
  const mail = crownRequestMail(data);

  it('uses the provider once a key is set', () => {
    const request = mailRequest(mail, { ...resend, inbox: 'http://127.0.0.1/inbox' });
    expect(request?.url).toBe('https://api.resend.com/emails');
    expect(request?.init.headers).toMatchObject({ Authorization: 'Bearer key', 'Idempotency-Key': 'crown-request-r1' });
    expect(JSON.parse(String(request?.init.body))).toMatchObject({ from: resend.from, to: ['owner@example.test'], subject: mail.subject });
  });

  it('uses the local inbox only without a key, and nothing without either', () => {
    expect(mailRequest(mail, { apiKey: '', from: '', inbox: 'http://127.0.0.1/inbox' })?.url).toBe('http://127.0.0.1/inbox');
    expect(mailRequest(mail, { apiKey: '', from: '', inbox: null })).toBeNull();
    expect(mailRequest(mail, { apiKey: 'key', from: '', inbox: null })).toBeNull();
  });

  it('says whether the mail was accepted and logs no address or text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendMail(mail, resend, async () => new Response('{}', { status: 200 }))).toBe(true);
    expect(await sendMail(mail, resend, async () => new Response('{}', { status: 422 }))).toBe(false);
    expect(await sendMail(mail, resend, async () => Promise.reject(new TypeError('owner@example.test')))).toBe(false);
    expect(await sendMail(mail, { apiKey: '', from: '', inbox: null })).toBe(false);
    expect(log).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/owner@|Lena|Eichen/);
  });
});

describe('authTemplate', () => {
  it.each(AUTH_MAIL_NAMES)('is what supabase/templates/%s.html holds (pnpm mails)', async (name) => {
    await expect(authTemplate(name)).toMatchFileSnapshot(`../../../../supabase/templates/${name}.html`);
  });

  it('keeps the placeholders of the sign-in service and loads nothing from outside', () => {
    const html = authTemplate('email_change');
    expect(html).toContain('href="{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=email_change"');
    expect(html).toContain('{{ .NewEmail }}');
    for (const name of AUTH_MAIL_NAMES) expect(authTemplate(name)).not.toMatch(/<img|<link|url\(|https?:/);
  });
});
