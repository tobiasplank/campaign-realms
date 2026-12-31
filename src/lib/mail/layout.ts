/**
 * The one look of every mail (redesign, plan
 * documentation/20261230_plan_redesign_foundation.md): seal and name on the
 * ground of the reader's theme (colors.ts), the text on a quiet surface. Used
 * by the mails the application sends itself and by the templates of the
 * sign-in service (authTemplates.ts). Mail programs know no custom properties,
 * and some drop the style block: the colors stand as inline values, those of
 * the light mode replace them by class where the program asks for them.
 * No web fonts and no picture but the seal beside the name (seal.ts).
 */
import type { Locale } from '../../i18n';
import { MAIL_BUTTON_INK, type MailColors, type MailLook } from './colors';
import { ATTACHED_SEAL, MAIL_SEAL_EDGE } from './seal';

/** How the colors get into a document: as values, or as placeholders of the sign-in service (authTemplates.ts) */
export interface MailPaint {
  /** The inline values, which every program shows */
  colors: MailColors;
  /** `dark` or `light dark` (the program decides) */
  scheme: string;
  /** The style block with the light mode, empty where the account chose the dark one */
  style: string;
}

/** The light colors by class: `t-` for text, `g-` for grounds, `b-` for borders */
export const lightStyle = (light: MailColors): string =>
  [
    '<style>',
    ':root{color-scheme:light dark;supported-color-schemes:light dark}',
    '@media (prefers-color-scheme:light){',
    ...(['ink', 'soft', 'action'] as const).map((name) => `.t-${name}{color:${light[name]}!important}`),
    ...(['ground', 'card', 'code', 'button'] as const).map((name) => `.g-${name}{background-color:${light[name]}!important}`),
    ...(['action', 'line', 'edge'] as const).map((name) => `.b-${name}{border-color:${light[name]}!important}`),
    '}',
    '</style>',
  ].join('\n');

const paintOf = ({ alwaysDark, dark, light }: MailLook): MailPaint => ({
  colors: dark,
  scheme: alwaysDark ? 'dark' : 'light dark',
  style: alwaysDark ? '' : lightStyle(light),
});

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
  seal?: string;
  look: MailLook | MailPaint;
}

type Colors = MailPaint['colors'];

const paragraph = (text: string, { ink }: Colors): string => `<p class="t-ink" style="margin:0 0 16px;font-family:${SANS};font-size:16px;line-height:1.55;color:${ink};">${escapeHtml(text)}</p>`;

const codeBlock = (code: string, { ink, code: ground }: Colors): string =>
  `<p class="t-ink g-code" style="margin:4px 0 20px;padding:18px 8px;text-align:center;font-family:Consolas,Menlo,'Courier New',monospace;font-size:32px;font-weight:700;line-height:1.1;letter-spacing:3px;color:${ink};background-color:${ground};border-radius:9px;">${escapeHtml(code)}</p>`;

const buttonBlock = ({ label, href, hint }: NonNullable<MailContent['button']>, { button, action, soft }: Colors): string[] => [
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 20px;"><tr><td class="g-button b-action" bgcolor="${button}" style="background-color:${button};border:1px solid ${action};border-radius:9px;">`,
  `<a href="${href}" style="display:inline-block;padding:14px 24px;font-family:${SANS};font-size:16px;font-weight:700;line-height:1.3;color:${MAIL_BUTTON_INK};text-decoration:none;">${escapeHtml(label)}</a>`,
  '</td></tr></table>',
  `<p class="t-soft" style="margin:0 0 4px;font-family:${SANS};font-size:14px;line-height:1.5;color:${soft};">${escapeHtml(hint)}</p>`,
  `<p style="margin:0;font-family:${SANS};font-size:14px;line-height:1.5;word-break:break-all;"><a class="t-action" href="${href}" style="color:${action};">${href}</a></p>`,
];

const linkBlock = ({ label, href }: NonNullable<MailContent['button']>, { action }: Colors): string =>
  `<p style="margin:0;font-family:${SANS};font-size:16px;line-height:1.55;"><a class="t-action" href="${href}" style="font-weight:700;color:${action};">${escapeHtml(label)}</a></p>`;

/** The whole HTML document of a mail */
export function mailDocument({ locale, heading, paragraphs, code, button, footer, seal = ATTACHED_SEAL, look }: MailContent): string {
  const { colors, scheme, style } = 'alwaysDark' in look ? paintOf(look) : look;
  return [
    '<!doctype html>',
    `<html lang="${locale}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta name="color-scheme" content="${scheme}">`,
    `<meta name="supported-color-schemes" content="${scheme}">`,
    `<title>${escapeHtml(heading)}</title>`,
    ...(style ? [style] : []),
    '</head>',
    `<body class="g-ground" bgcolor="${colors.ground}" style="margin:0;padding:0;background-color:${colors.ground};">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(paragraphs[0] ?? heading)}</div>`,
    `<table class="g-ground" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${colors.ground}" style="background-color:${colors.ground};"><tr><td align="center" style="padding:28px 12px 40px;">`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">',
    '<tr><td align="center" style="padding:0 0 20px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>',
    // Without a text of its own: the name stands right beside it
    `<td style="padding:0 10px 0 0;"><img src="${seal}" width="${MAIL_SEAL_EDGE}" height="${MAIL_SEAL_EDGE}" alt="" style="display:block;border:0;"></td>`,
    `<td class="t-ink" style="font-family:${SERIF};font-size:21px;font-weight:700;color:${colors.ink};">Campaign Realms</td>`,
    '</tr></table></td></tr>',
    `<tr><td class="g-card b-edge" bgcolor="${colors.card}" style="background-color:${colors.card};border:1px solid ${colors.edge};border-radius:12px;padding:26px 22px;">`,
    `<h1 class="t-ink" style="margin:0 0 12px;font-family:${SERIF};font-size:24px;font-weight:700;line-height:1.25;color:${colors.ink};">${escapeHtml(heading)}</h1>`,
    // A border: mail programs that darken a mail darken its grounds
    `<div class="b-line" style="width:72px;margin:0 0 18px;border-top:2px solid ${colors.line};font-size:0;line-height:0;">&nbsp;</div>`,
    ...paragraphs.slice(0, 1).map((text) => paragraph(text, colors)),
    ...(code ? [codeBlock(code, colors)] : []),
    ...paragraphs.slice(1).map((text) => paragraph(text, colors)),
    ...(button ? (code ? [linkBlock(button, colors)] : buttonBlock(button, colors)) : []),
    '</td></tr>',
    `<tr><td class="t-soft" align="center" style="padding:20px 24px 0;font-family:${SANS};font-size:14px;line-height:1.5;color:${colors.soft};">${escapeHtml(footer)}</td></tr>`,
    '</table>',
    '</td></tr></table>',
    '</body>',
    '</html>',
  ].join('\n');
}
