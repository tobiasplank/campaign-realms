// Mails the application sends itself (plan documentation/20261221_plan_next_stage/03_roles.md, phase 3)
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME, SEAL_THEMES } from '../../brand/colors';
import { LOCALES } from '../../../i18n';
import { isStaticPath } from '../../staticPaths';
import { AUTH_MAIL_NAMES, authTemplate } from '../authTemplates';
import { crownRequestMail, mailLocale, type CrownMailData } from '../crownRequest';
import { THEMES } from '../../appearance';
import { contrast } from '../../themeColors';
import { MAIL_BUTTON_INK, MAIL_COLOR_NAMES, mailLook, turned, type MailColors } from '../colors';
import { ATTACHED_SEAL, hostedSeal, mailSealPath } from '../seal';
import { sealPicture } from '../sealPicture';
import { MAIL_SEAL } from '../seal.generated';
import { signInCodeMail } from '../signInCode';
import { mailRequest, sendMail, type MailConfig } from '../send';

const data: CrownMailData = {
  requestId: 'r1',
  to: 'owner@example.test',
  locale: 'de',
  look: mailLook({}),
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
    const request = mailRequest(mail, { ...resend, inbox: 'http://127.0.0.1/inbox' }, 'seal');
    expect(request?.url).toBe('https://api.resend.com/emails');
    expect(request?.init.headers).toMatchObject({ Authorization: 'Bearer key', 'Idempotency-Key': 'crown-request-r1' });
    expect(JSON.parse(String(request?.init.body))).toMatchObject({ from: resend.from, to: ['owner@example.test'], subject: mail.subject });
  });

  it('uses the local inbox only without a key, and nothing without either', () => {
    expect(mailRequest(mail, { apiKey: '', from: '', inbox: 'http://127.0.0.1/inbox' }, 'seal')?.url).toBe('http://127.0.0.1/inbox');
    expect(mailRequest(mail, { apiKey: '', from: '', inbox: null }, 'seal')).toBeNull();
    expect(mailRequest(mail, { apiKey: 'key', from: '', inbox: null }, 'seal')).toBeNull();
  });

  it('brings the seal along, so our own mails load nothing', async () => {
    expect(mail.html.match(/<img src="[^"]*"/g)).toEqual([`<img src="${ATTACHED_SEAL}"`]);
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{}'));
    await sendMail(mail, resend, fetcher);
    const sent = JSON.parse(String(fetcher.mock.calls[0][1]?.body)) as { attachments: { content: string; content_id: string }[] };
    expect(sent.attachments.map((part) => [`cid:${part.content_id}`, part.content])).toEqual([[ATTACHED_SEAL, MAIL_SEAL]]);
  });

  it('draws the seal in the wax of the theme, the same picture the sign-in service names', async () => {
    for (const theme of SEAL_THEMES) {
      const path = mailSealPath(theme === DEFAULT_THEME ? '' : `-${theme}`);
      expect(readFileSync(`public${path}`).toString('base64'), theme).toBe(await sealPicture(mailLook({ theme }).wax));
      expect(isStaticPath(path)).toBe(true);
    }
    expect(await sealPicture('#336699')).not.toBe(MAIL_SEAL);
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

describe('mailDocument', () => {
  const OWN = [
    ['#8f7c69', '#ffff00', '#ff0000'],
    ['#0000ff', '#ffffff', '#000000'],
    ['#ffffff', '#00ff00', '#00ff00'],
    ['#ff0000', '#ff0000', '#0000ff'],
    ['#00ffcc', '#000000', '#ff00ff'],
  ].map(([ownBase, ownMain, ownAccent]) => ({ appearance: { theme: 'own', ownBase, ownMain, ownAccent } }));
  const accounts = [...THEMES.filter((theme) => theme !== 'own').map((theme) => ({ theme })), ...OWN];

  it.each(accounts)('keeps text, link, button, line and surfaces apart in both modes: %j', (account) => {
    const { dark, light } = mailLook(account);
    for (const colors of [dark, light]) {
      for (const ground of ['ground', 'card', 'code'] as const) for (const text of ['ink', 'soft', 'action'] as const) expect(contrast(colors[text], colors[ground]), `${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.ink, colors.code)).toBeGreaterThanOrEqual(7);
      expect(contrast(MAIL_BUTTON_INK, colors.button)).toBeGreaterThanOrEqual(4.5);
      // The button's edge and the line below the heading
      expect(contrast(colors.line, colors.card)).toBeGreaterThanOrEqual(3);
      // The surface and its edge
      expect(contrast(colors.card, colors.ground)).toBeGreaterThanOrEqual(1.15);
      expect(contrast(colors.edge, colors.ground)).toBeGreaterThanOrEqual(1.5);
    }
  });

  it.each(accounts)('stays readable where a mail program turns every color around: %j', (account) => {
    const { dark } = mailLook(account);
    for (const text of ['ink', 'soft', 'action'] as const) for (const ground of ['ground', 'card', 'code'] as const) expect(contrast(turned(dark[text]), turned(dark[ground])), `${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(turned(MAIL_BUTTON_INK), turned(dark.button))).toBeGreaterThanOrEqual(4.5);
  });

  const htmlFor = (metadata: unknown) => crownRequestMail({ ...data, look: mailLook(metadata) }).html;
  const has = (html: string, colors: MailColors) => html.includes(`background-color:${colors.card};border:1px solid ${colors.edge};border-radius:12px`);

  it('turns light and dark around and keeps the tone', () => {
    expect(['#000000', '#7c401c', turned('#7c401c')].map(turned)).toEqual(['#ffffff', '#e3a783', '#7c401c']);
  });

  it('takes the theme of the account, and the default theme without a choice', () => {
    const coal = mailLook({ theme: 'warm-coal' });
    expect(mailLook(undefined)).toEqual(coal);
    expect(mailLook({ theme: 'deep-forest' })).toEqual(coal);
    expect(mailLook(OWN[0]).dark).not.toEqual(coal.dark);
  });

  it('is dark only where the account chose it', () => {
    const html = htmlFor({ appearance: { theme: 'plum', colorMode: 'dark' } });
    expect(has(html, mailLook({ theme: 'plum' }).dark)).toBe(true);
    expect(html).toContain('<meta name="color-scheme" content="dark">');
    expect(html).not.toContain('<style>');
  });

  it.each(['system', 'light'])('is dark inline for %s, with every light color for programs that ask for it', (colorMode) => {
    const html = htmlFor({ appearance: { colorMode } });
    const { dark, light } = mailLook({});
    expect(has(html, dark)).toBe(true);
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    const style = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
    for (const name of MAIL_COLOR_NAMES) expect(style).toContain(light[name]);
    for (const name of new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap((match) => match[1].split(' ')))) expect(style).toContain(`.${name}{`);
  });

  it('makes the code the one thing that stands out: the way to a new password is a text link', () => {
    const { html } = signInCodeMail({ to: 'a@example.test', locale: 'de', look: mailLook({}), origin: 'https://realm.example.test', at: new Date('2026-12-30T01:50:00Z'), device: 'Firefox auf Linux', code: 'K7RM2QXD', confirms: false });
    expect(html).toContain('>K7RM-2QXD</p>');
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).not.toContain('Falls der Button');
    expect(crownRequestMail(data).html.match(/<a /g)).toHaveLength(2);
  });
});

describe('authTemplate', () => {
  it.each(AUTH_MAIL_NAMES)('is what supabase/templates/%s.html holds (pnpm mails)', async (name) => {
    await expect(authTemplate(name)).toMatchFileSnapshot(`../../../../supabase/templates/${name}.html`);
  });

  it.each(AUTH_MAIL_NAMES)('reads an account of any shape: %s', (name) => {
    const template = authTemplate(name);
    // Only an object is looked into
    for (const path of ['.Data.appearance', '.Data.mailColors', '.dark', '.light']) {
      const [, ...bodies] = template.split(`{{- with ${path} }}`);
      expect(bodies, path).toHaveLength(1);
      expect(bodies[0].startsWith('{{- if eq (printf "%T" .) "map[string]interface {}" }}'), path).toBe(true);
    }
    // Only text is compared
    expect(template).not.toMatch(/eq \.|eq \$\w+ \./);
    expect(template.match(/\.Data\.\w+(?=\) ")/g)).toEqual(['.Data.locale']);
  });

  it('keeps the placeholders of the sign-in service and loads nothing but the seal, from our own domain and the same for everyone with the theme', () => {
    const html = authTemplate('email_change');
    expect(html).toContain('href="{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=email_change"');
    expect(html).toContain('{{ .NewEmail }}');
    for (const name of AUTH_MAIL_NAMES) {
      const template = authTemplate(name);
      expect(template.match(/<img src="[^"]*"/g)).toEqual(Array(LOCALES.length).fill('<img src="https://campaign-realms.eu/mail-seal{{ $seal }}.png"'));
      expect(template.replaceAll(hostedSeal('{{ $seal }}'), '')).not.toMatch(/<link|url\(|https?:/);
    }
  });
});
