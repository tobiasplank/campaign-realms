/**
 * The mails of the sign-in service (Supabase Auth) in the look of layout.ts.
 * Their files in supabase/templates/ are generated from here and the
 * dictionaries: `pnpm mails` writes them, the test in __tests__ fails when
 * they differ. Placeholders are those of the service; the language follows
 * the locale in the account's metadata, the colors its stored appearance
 * (colors.ts), as variables set before the first line of the mail. Own colors
 * can't be computed there: the account keeps those of its mails
 * (`mailColors`, api/user/appearance.ts); until then, and for a sign-up, the
 * default theme shows.
 */
import { LOCALES, translate, type Locale } from '../../i18n';
import { DEFAULT_THEME, SEAL_THEMES, type SealTheme } from '../brand/colors';
import { MAIL_COLOR_NAMES, PALE_NAMES, storedNames, themeMailColors, type MailColorName, type MailColors } from './colors';
import { lightStyle, mailDocument, type MailPaint } from './layout';
import { hostedSeal } from './seal';

/** File name in supabase/templates/ -> texts and, with a link, its type */
const AUTH_MAILS = {
  confirmation: { texts: 'mails.confirmation', link: 'signup' },
  email_change: { texts: 'mails.emailChange', link: 'email_change' },
  recovery: { texts: 'mails.recovery', link: 'recovery' },
  password_changed_notification: { texts: 'mails.passwordChanged', link: null },
} as const;

export type AuthMail = keyof typeof AUTH_MAILS;
export const AUTH_MAIL_NAMES = Object.keys(AUTH_MAILS) as AuthMail[];

/** The names of each part of a `MailPalette` */
const PARTS = { dark: MAIL_COLOR_NAMES, light: MAIL_COLOR_NAMES, pale: PALE_NAMES } as const;
type Part = keyof typeof PARTS;
const isPale = (name: MailColorName): boolean => PALE_NAMES.some((pale) => pale === name);
const variable = (part: Part, name: MailColorName): string => `$${part}_${name}`;
const placeholders = (nameOf: (name: MailColorName) => string): MailColors => ({
  ground: nameOf('ground'),
  card: nameOf('card'),
  code: nameOf('code'),
  ink: nameOf('ink'),
  soft: nameOf('soft'),
  line: nameOf('line'),
  action: nameOf('action'),
  button: nameOf('button'),
});

/** Sets every color of a theme; `sign` is `:=` where the variables begin */
const setTheme = (theme: SealTheme, sign: ':=' | '='): string => {
  const colors = themeMailColors(theme);
  return [
    `{{- $seal ${sign} "${theme === DEFAULT_THEME ? '' : `-${theme}`}" }}`,
    ...(['dark', 'light'] as const).flatMap((part) => MAIL_COLOR_NAMES.map((name) => `{{- ${variable(part, name)} ${sign} "${colors[part][name]}" }}`)),
    ...PALE_NAMES.map((name) => `{{- ${variable('pale', name)} ${sign} "${colors.pale[name]}" }}`),
  ].join('');
};

/**
 * Which colors the mail takes. Everything here may be missing in an account
 * (`with` skips it), and `printf` turns whatever stands there into text, so
 * comparing never fails and no mail is held back by its look.
 */
const PALETTE = [
  '{{- $theme := "" }}{{- $mode := "system" }}',
  '{{- with .Data.theme }}{{ $theme = printf "%v" . }}{{ end }}',
  '{{- with .Data.appearance }}{{ with .theme }}{{ $theme = printf "%v" . }}{{ end }}{{ with .colorMode }}{{ $mode = printf "%v" . }}{{ end }}{{ end }}',
  setTheme(DEFAULT_THEME, ':='),
  ...SEAL_THEMES.filter((theme) => theme !== DEFAULT_THEME).map(
    (theme, index) => `{{- ${index ? 'else if' : 'if'} or ${storedNames(theme).map((name) => `(eq $theme "${name}")`).join(' ')} }}${setTheme(theme, '=')}`,
  ),
  '{{- else if eq $theme "own" }}{{- with .Data.mailColors }}',
  ...(['dark', 'light', 'pale'] as const).map((part) => `{{- with .${part} }}${PARTS[part].map((name) => `{{- with .${name} }}{{ ${variable(part, name)} = printf "%v" . }}{{ end }}`).join('')}{{- end }}`),
  '{{- end }}{{- end }}',
  '{{- $scheme := "light dark" }}{{- if or (eq $mode "dark") (eq $mode "light") }}{{ $scheme = $mode }}{{ end }}',
  ...MAIL_COLOR_NAMES.map((name) => `{{- $${name} := ${variable('dark', name)} }}{{- if eq $scheme "light" }}{{ $${name} = ${variable(isPale(name) ? 'pale' : 'light', name)} }}{{ end }}`),
].join('\n');

const PAINT: MailPaint = {
  colors: placeholders((name) => `{{ $${name} }}`),
  scheme: '{{ $scheme }}',
  style: `{{ if eq $scheme "light dark" }}${lightStyle(placeholders((name) => `{{ ${variable('light', name)} }}`))}{{ end }}`,
};

/** The redirect URL already carries ?next=..., so parameters are appended */
const linkOf = (type: string): string => `{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=${type}`;

function localizedMail(name: AuthMail, locale: Locale): string {
  const { texts, link } = AUTH_MAILS[name];
  const text = (key: string) => translate(locale, `${texts}.${key}`, { email: '{{ .Email }}', newEmail: '{{ .NewEmail }}' });
  return mailDocument({
    locale,
    heading: text('heading'),
    paragraphs: [text('text'), text('more')],
    ...(link ? { button: { label: text('button'), href: linkOf(link), hint: translate(locale, 'mails.linkHint') } } : {}),
    footer: text('footer'),
    seal: hostedSeal('{{ $seal }}'),
    look: PAINT,
  });
}

/** The template file: every language, chosen by the service */
export function authTemplate(name: AuthMail): string {
  const others = LOCALES.filter((locale) => locale !== 'en');
  return [
    '<!-- Generated by `pnpm mails` from src/lib/mail/authTemplates.ts and the dictionaries. Do not edit. -->',
    PALETTE,
    ...others.map((locale, index) => `{{ ${index === 0 ? 'if' : 'else if'} eq .Data.locale "${locale}" }}\n${localizedMail(name, locale)}`),
    `{{ else }}\n${localizedMail(name, 'en')}`,
    '{{ end }}\n',
  ].join('\n');
}
