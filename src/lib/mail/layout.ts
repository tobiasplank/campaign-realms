/**
 * The one look of every mail (plan
 * documentation/20261221_plan_next_stage/03_roles.md, phase 3): the dark card
 * with gold and forest green of the default theme. Used by the mails the
 * application sends itself and by the templates of the sign-in service
 * (authTemplates.ts). Mail programs know neither custom properties nor
 * stylesheets, so the colors of global.css stand here as inline values. No
 * web fonts and no picture but the seal beside the name (seal.ts).
 */
import type { Locale } from '../../i18n';
import { ATTACHED_SEAL, type HOSTED_SEAL, MAIL_SEAL_EDGE } from './seal';

const COLORS = {
  canvas: '#090d10',
  card: '#0f1722',
  line: '#29343f',
  gold: '#c5a059',
  goldLight: '#e2c275',
  forest: '#2d6a4f',
  forestLight: '#40916c',
  sprout: '#74c69d',
  heading: '#f8fafc',
  text: '#d2ddd5',
  muted: '#a8b9ad',
} as const;

/** The wordmark, in the heading font of the pages; where Alegreya isn't installed the serif stands in */
const BRAND = "Alegreya, 'Palatino Linotype', Palatino, Georgia, 'Times New Roman', serif";
const SERIF = "'Palatino Linotype', Palatino, Georgia, 'Times New Roman', serif";
const SANS = "Inter, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** Text for HTML; braces of the sign-in service's placeholders stay */
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export interface MailContent {
  locale: Locale;
  heading: string;
  /** Paragraphs above the button; the first one also previews the mail in the inbox */
  paragraphs: string[];
  /** A code to type, large below the first paragraph */
  code?: string;
  /** `href` is written as it stands: escaped by the caller */
  button?: { label: string; href: string; hint: string };
  /** What to know besides, small below the line */
  footer: string;
  /** Where the seal comes from; without it the mail brings it along (send.ts) */
  seal?: typeof ATTACHED_SEAL | typeof HOSTED_SEAL;
}

const paragraph = (text: string): string => `<p style="margin:0 0 16px;font-family:${SANS};font-size:16px;line-height:1.6;color:${COLORS.text};">${escapeHtml(text)}</p>`;

const codeBlock = (code: string): string =>
  `<p style="margin:0 0 20px;padding:16px;text-align:center;font-family:Consolas,Menlo,monospace;font-size:30px;font-weight:700;letter-spacing:5px;color:${COLORS.heading};background-color:${COLORS.canvas};border:1px solid ${COLORS.forestLight};border-radius:10px;">${escapeHtml(code)}</p>`;

const buttonBlock = ({ label, href, hint }: NonNullable<MailContent['button']>): string[] => [
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;"><tr><td bgcolor="${COLORS.forest}" style="background-color:${COLORS.forest};border:1px solid ${COLORS.forestLight};border-radius:10px;">`,
  `<a href="${href}" style="display:inline-block;padding:13px 26px;font-family:${SANS};font-size:16px;font-weight:600;line-height:1.3;color:${COLORS.heading};text-decoration:none;">${escapeHtml(label)}</a>`,
  '</td></tr></table>',
  `<p style="margin:0 0 6px;font-family:${SANS};font-size:13px;line-height:1.5;color:${COLORS.muted};">${escapeHtml(hint)}</p>`,
  `<p style="margin:0;font-family:${SANS};font-size:13px;line-height:1.5;word-break:break-all;"><a href="${href}" style="color:${COLORS.sprout};">${href}</a></p>`,
];

/** The whole HTML document of a mail */
export function mailDocument({ locale, heading, paragraphs, code, button, footer, seal = ATTACHED_SEAL }: MailContent): string {
  return [
    '<!doctype html>',
    `<html lang="${locale}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="dark">',
    '<meta name="supported-color-schemes" content="dark">',
    `<title>${escapeHtml(heading)}</title>`,
    '</head>',
    `<body bgcolor="${COLORS.canvas}" style="margin:0;padding:0;background-color:${COLORS.canvas};">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(paragraphs[0] ?? heading)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.canvas}" style="background-color:${COLORS.canvas};"><tr><td align="center" style="padding:32px 12px;">`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">',
    '<tr><td align="center" style="padding:0 0 18px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>',
    // Without a text of its own: the name stands right beside it
    `<td style="padding:0 10px 0 0;"><img src="${seal}" width="${MAIL_SEAL_EDGE}" height="${MAIL_SEAL_EDGE}" alt="" style="display:block;border:0;"></td>`,
    `<td style="font-family:${BRAND};font-size:24px;font-weight:700;color:${COLORS.sprout};">Campaign Realms</td>`,
    '</tr></table></td></tr>',
    `<tr><td bgcolor="${COLORS.card}" style="background-color:${COLORS.card};border:1px solid ${COLORS.line};border-top:3px solid ${COLORS.gold};border-radius:14px;padding:32px 28px;">`,
    `<h1 style="margin:0 0 14px;font-family:${SERIF};font-size:24px;font-weight:700;line-height:1.3;color:${COLORS.heading};">${escapeHtml(heading)}</h1>`,
    `<table role="presentation" width="72" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td height="2" bgcolor="${COLORS.gold}" style="height:2px;line-height:2px;font-size:0;background-color:${COLORS.gold};">&nbsp;</td></tr></table>`,
    ...paragraphs.slice(0, 1).map(paragraph),
    ...(code ? [codeBlock(code)] : []),
    ...paragraphs.slice(1).map(paragraph),
    ...(button ? buttonBlock(button) : []),
    '</td></tr>',
    `<tr><td align="center" style="padding:20px 24px 0;font-family:${SANS};font-size:13px;line-height:1.6;color:${COLORS.muted};">${escapeHtml(footer)}</td></tr>`,
    '</table>',
    '</td></tr></table>',
    '</body>',
    '</html>',
  ].join('\n');
}
