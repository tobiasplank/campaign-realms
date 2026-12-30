/**
 * The one look of every mail (redesign, plan
 * documentation/20261230_plan_redesign_foundation.md): seal and name on the
 * ground of the default theme, the text on a quiet surface, light or dark as
 * the device asks. Used by the mails the application sends itself and by the
 * templates of the sign-in service (authTemplates.ts). Mail programs know no
 * custom properties, and some drop the style block: the light colors stand as
 * inline values, the dark ones replace them by class where the program can.
 * No web fonts and no picture but the seal beside the name (seal.ts).
 */
import type { Locale } from '../../i18n';
import { ATTACHED_SEAL, type HOSTED_SEAL, MAIL_SEAL_EDGE } from './seal';

/** The colors of deep-forest, the default theme (src/lib/themeColors.ts), mixed where the pages use transparency: light, dark */
export const MAIL_COLORS = {
  ground: ['#f2efdc', '#0c140b'],
  card: ['#e3e1ce', '#1c231a'],
  code: ['#d5d5c2', '#2a3025'],
  ink: ['#172616', '#f2eadb'],
  soft: ['#3a4e37', '#bdc8bc'],
  gold: ['#7c500e', '#e2b55c'],
  action: ['#2f5f2c', '#9fcb8c'],
} as const;
type MailColor = keyof typeof MAIL_COLORS;

/** The button looks the same in both */
const BUTTON = { ground: '#2c582b', ink: '#fbf4e2' } as const;

/** The dark colors by class: `t-` for text, `g-` for grounds; Outlook on the web marks its dark mode with an attribute instead */
function darkStyle(): string {
  const rules = (prefix: string) =>
    (Object.keys(MAIL_COLORS) as MailColor[]).flatMap((name) => [`${prefix}.t-${name}{color:${MAIL_COLORS[name][1]}!important}`, `${prefix}.g-${name}{background-color:${MAIL_COLORS[name][1]}!important}`]).join('\n');
  return `<style>\n:root{color-scheme:light dark;supported-color-schemes:light dark}\n@media (prefers-color-scheme:dark){\n${rules('')}\n}\n${rules('[data-ogsc] ')}\n</style>`;
}

const light = (name: MailColor): string => MAIL_COLORS[name][0];

const SERIF = "'EB Garamond', Garamond, Georgia, 'Times New Roman', serif";
const SANS = "'Alegreya Sans', -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** Text for HTML; braces of the sign-in service's placeholders stay */
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export interface MailContent {
  locale: Locale;
  heading: string;
  /** Paragraphs above the button; the first one also previews the mail in the inbox */
  paragraphs: string[];
  /** A code to type, large below the first paragraph */
  code?: string;
  /** `href` is written as it stands: escaped by the caller. Below a code it is a text link: whoever signs in needs the code, not the button */
  button?: { label: string; href: string; hint: string };
  /** What to know besides, small below the line */
  footer: string;
  /** Where the seal comes from; without it the mail brings it along (send.ts) */
  seal?: typeof ATTACHED_SEAL | typeof HOSTED_SEAL;
}

const paragraph = (text: string): string => `<p class="t-ink" style="margin:0 0 16px;font-family:${SANS};font-size:16px;line-height:1.55;color:${light('ink')};">${escapeHtml(text)}</p>`;

const codeBlock = (code: string): string =>
  `<p class="t-ink g-code" style="margin:4px 0 20px;padding:18px 8px;text-align:center;font-family:Consolas,Menlo,'Courier New',monospace;font-size:32px;font-weight:700;line-height:1.1;letter-spacing:3px;color:${light('ink')};background-color:${light('code')};border-radius:9px;">${escapeHtml(code)}</p>`;

const buttonBlock = ({ label, href, hint }: NonNullable<MailContent['button']>): string[] => [
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 20px;"><tr><td bgcolor="${BUTTON.ground}" style="background-color:${BUTTON.ground};border-radius:9px;">`,
  `<a href="${href}" style="display:inline-block;padding:14px 24px;font-family:${SANS};font-size:16px;font-weight:700;line-height:1.3;color:${BUTTON.ink};text-decoration:none;">${escapeHtml(label)}</a>`,
  '</td></tr></table>',
  `<p class="t-soft" style="margin:0 0 4px;font-family:${SANS};font-size:14px;line-height:1.5;color:${light('soft')};">${escapeHtml(hint)}</p>`,
  `<p style="margin:0;font-family:${SANS};font-size:14px;line-height:1.5;word-break:break-all;"><a class="t-action" href="${href}" style="color:${light('action')};">${href}</a></p>`,
];

const linkBlock = ({ label, href }: NonNullable<MailContent['button']>): string =>
  `<p style="margin:0;font-family:${SANS};font-size:16px;line-height:1.55;"><a class="t-action" href="${href}" style="font-weight:700;color:${light('action')};">${escapeHtml(label)}</a></p>`;

/** The whole HTML document of a mail */
export function mailDocument({ locale, heading, paragraphs, code, button, footer, seal = ATTACHED_SEAL }: MailContent): string {
  return [
    '<!doctype html>',
    `<html lang="${locale}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="supported-color-schemes" content="light dark">',
    `<title>${escapeHtml(heading)}</title>`,
    darkStyle(),
    '</head>',
    `<body class="g-ground" bgcolor="${light('ground')}" style="margin:0;padding:0;background-color:${light('ground')};">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(paragraphs[0] ?? heading)}</div>`,
    `<table class="g-ground" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${light('ground')}" style="background-color:${light('ground')};"><tr><td align="center" style="padding:28px 12px 40px;">`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">',
    '<tr><td align="center" style="padding:0 0 20px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>',
    // Without a text of its own: the name stands right beside it
    `<td style="padding:0 10px 0 0;"><img src="${seal}" width="${MAIL_SEAL_EDGE}" height="${MAIL_SEAL_EDGE}" alt="" style="display:block;border:0;"></td>`,
    `<td class="t-ink" style="font-family:${SERIF};font-size:21px;font-weight:700;color:${light('ink')};">Campaign Realms</td>`,
    '</tr></table></td></tr>',
    `<tr><td class="g-card" bgcolor="${light('card')}" style="background-color:${light('card')};border-radius:12px;padding:26px 22px;">`,
    `<h1 class="t-ink" style="margin:0 0 12px;font-family:${SERIF};font-size:24px;font-weight:700;line-height:1.25;color:${light('ink')};">${escapeHtml(heading)}</h1>`,
    `<table role="presentation" width="72" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;"><tr><td class="g-gold" height="2" bgcolor="${light('gold')}" style="height:2px;line-height:2px;font-size:0;background-color:${light('gold')};">&nbsp;</td></tr></table>`,
    ...paragraphs.slice(0, 1).map(paragraph),
    ...(code ? [codeBlock(code)] : []),
    ...paragraphs.slice(1).map(paragraph),
    ...(button ? (code ? [linkBlock(button)] : buttonBlock(button)) : []),
    '</td></tr>',
    `<tr><td class="t-soft" align="center" style="padding:20px 24px 0;font-family:${SANS};font-size:14px;line-height:1.5;color:${light('soft')};">${escapeHtml(footer)}</td></tr>`,
    '</table>',
    '</td></tr></table>',
    '</body>',
    '</html>',
  ].join('\n');
}
