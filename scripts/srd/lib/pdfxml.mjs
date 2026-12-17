// @ts-check
/**
 * Reads the XML produced by `pdftohtml -xml -i` for the SRD 5.2.1 PDFs and
 * turns it into an ordered list of styled lines and paragraphs.
 *
 * Both PDFs (EN and DE) share the same typography; only colors differ. Text
 * roles are therefore derived from font size and family, never from color:
 *
 *   35-39 SemiBold  chapter      27 SemiBold  h2       23 SemiBold  h3
 *   21 SemiBold     h4           18 SemiBold  h5 (e.g. "Level 1: Second Wind")
 *   15 Cambria      body         14 GillSans/Optima/Cambria  table or sidebar
 *   17 GillSans     page footer  (dropped)
 */
import { readFileSync } from 'node:fs';

/** @typedef {'chapter'|'h2'|'h3'|'h4'|'h5'|'h5plain'|'body'|'small'|'caps'|'footer'|'other'} Role */

/**
 * @typedef {object} Line
 * @property {number} page
 * @property {number} column  0 = left, 1 = right
 * @property {number} top
 * @property {number} left
 * @property {number} width
 * @property {Role} role
 * @property {string} text     plain text, markup removed
 * @property {string} raw      text with <b>/<i> markup only
 * @property {boolean} runIn   starts with a bold run-in heading ("**Darkvision.** You ...")
 * @property {boolean} indent  starts a new paragraph (leading spaces in body text)
 */

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" };

/** @param {string} value */
export function decodeEntities(value) {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&(amp|lt|gt|quot|apos|#39);/g, (entity) => ENTITIES[/** @type {keyof typeof ENTITIES} */ (entity)] ?? entity);
}

/**
 * @param {number} size
 * @param {string} family
 * @returns {Role}
 */
function roleOf(size, family) {
  const semi = family.includes('SemiBold');
  if (family.includes('SC700')) return 'caps';
  if (size >= 35 && semi) return 'chapter';
  if (size === 27 && semi) return 'h2';
  if (size === 23 && semi) return 'h3';
  if (size === 21 && semi) return 'h4';
  if (size === 18 && semi) return 'h5';
  if (size === 18) return 'h5plain';
  if (size === 17 && family.includes('GillSans')) return 'footer';
  if (size === 15 && family.includes('Cambria')) return 'body';
  if (size <= 16) return 'small';
  return 'other';
}

/**
 * Parses a pdftohtml XML file into lines in reading order (per page: left
 * column top to bottom, then right column).
 * @param {string} path
 * @returns {Line[]}
 */
export function readLines(path) {
  const xml = readFileSync(path, 'utf8');
  /** @type {Map<string, Role>} */
  const fonts = new Map();
  for (const m of xml.matchAll(/<fontspec id="(\d+)" size="(\d+)" family="([^"]+)"/g)) {
    fonts.set(m[1], roleOf(Number(m[2]), m[3]));
  }

  /** @type {Line[]} */
  const lines = [];
  for (const page of xml.matchAll(/<page number="(\d+)"[^>]*width="(\d+)"[^>]*>([\s\S]*?)<\/page>/g)) {
    const pageNumber = Number(page[1]);
    const middle = Number(page[2]) / 2;
    /** @type {Line[]} */
    const pageLines = [];
    for (const m of page[3].matchAll(/<text top="(\d+)" left="(\d+)" width="(\d+)" height="\d+" font="(\d+)">([\s\S]*?)<\/text>/g)) {
      const role = fonts.get(m[4]) ?? 'other';
      if (role === 'footer') continue;
      // NFC: the German PDF has a few combining diaereses ("u\u0308")
      const raw = decodeEntities(m[5].replace(/<(?!\/?[bi]>)[^>]+>/g, '')).normalize('NFC');
      const text = raw.replace(/<[^>]+>/g, '');
      if (!text.trim()) continue;
      const left = Number(m[2]);
      const width = Number(m[3]);
      // A line-end hyphen set in another font is its own text element right
      // after the word ("descrip" + "-"): it belongs to that word, so
      // joinText can remove the hyphenation
      const previous = pageLines[pageLines.length - 1];
      if (/^[-\u2011\u00ad]$/.test(text.trim()) && previous && previous.top === Number(m[1]) && Math.abs(previous.left + previous.width - left) <= 3 && /[A-Za-zÄÖÜäöüß](?:<\/[bi]>)*$/.test(previous.raw)) {
        previous.raw += text.trim();
        previous.text += text.trim();
        previous.width = left + width - previous.left;
        continue;
      }
      pageLines.push({
        page: pageNumber,
        column: left < middle - 20 ? 0 : 1,
        top: Number(m[1]),
        left,
        width,
        role,
        text: text.replace(/\s+$/, ''),
        raw: raw.replace(/\s+$/, ''),
        runIn: /^(<i>)?<b>/.test(raw.trimStart()),
        indent: /^\s{2,}/.test(text),
      });
    }
    pageLines.sort((a, b) => a.column - b.column || a.top - b.top || a.left - b.left);
    lines.push(...pageLines);
  }
  return lines;
}

/** Hyphen, non-breaking hyphen (used by the German PDF) and soft hyphen */
const HYPHEN = '[-\u2011\u00ad]';
const TRAILING = new RegExp(`([A-Za-zÄÖÜäöüß])${HYPHEN}((?:</[bi]>)*)$`);
const LEADING = /^((?:<[bi]>)*)([a-zäöüß])/;
const SUSPENDED = /^(?:<[bi]>)*(und|oder|bzw\.|sowie|bis)\b/;

/**
 * Joins two text fragments across a line break, removing hyphenation
 * ("Mar-" + "tial" -> "Martial") but keeping real compound hyphens before
 * capital letters ("Half-" + "Orc" stays "Half-Orc"). Works on plain text
 * and on text with <b>/<i> markup.
 * @param {string} a
 * @param {string} b
 */
export function joinText(a, b) {
  const left = a.replace(/\s+$/, '');
  const right = b.replace(/^\s+/, '');
  if (!left) return right;
  // German suspended hyphen: "Stich-" + "und Wuchtschaden" stays "Stich- und"
  if (new RegExp(`${HYPHEN}((?:</[bi]>)*)$`).test(left) && SUSPENDED.test(right)) {
    return `${left.replace(/\u2011/g, '-')} ${right}`;
  }
  const trailing = left.match(TRAILING);
  const leading = right.match(LEADING);
  if (trailing && leading) {
    // "<i>Presti-</i>" + "<i>digitation</i>": drop the tags around the break
    // so the word stays one emphasized word
    const closing = trailing[2].replace(/\//g, '');
    if (closing && closing === leading[1]) {
      return left.replace(TRAILING, '$1') + right.slice(leading[1].length);
    }
    return left.replace(TRAILING, '$1$2') + right;
  }
  if (new RegExp(`${HYPHEN}((?:</[bi]>)*)$`).test(left)) return left.replace(/\u2011/g, '-') + right;
  return `${left} ${right}`;
}

/**
 * Converts <b>/<i> markup to Markdown and normalizes whitespace and the
 * typographic hyphens of the PDFs.
 * @param {string} raw
 */
export function toMarkdown(raw) {
  return raw
    .replace(/<\/b>\s*<b>/g, ' ')
    .replace(/<\/i>\s*<i>/g, ' ')
    .replace(/<\/b><b>|<\/i><i>/g, '')
    .replace(/<i><b>([\s\S]*?)<\/b><\/i>/g, '<b>$1</b>')
    .replace(/<b>(\s*)([\s\S]*?)(\s*)<\/b>/g, (_, pre, inner, post) => (inner ? `${pre}**${inner}**${post}` : pre + post))
    .replace(/<i>(\s*)([\s\S]*?)(\s*)<\/i>/g, (_, pre, inner, post) => (inner ? `${pre}*${inner}*${post}` : pre + post))
    .replace(/<\/?[bi]>/g, '')
    .replace(/[\u2011]/g, '-')
    .replace(/\u00ad/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/**
 * @typedef {object} Block
 * @property {Role} role
 * @property {number} page
 * @property {string} text      plain text
 * @property {string} markdown  text with **bold** and *italic*
 * @property {string} raw       internal: joined markup
 * @property {Line[]} lines     source lines (positions, for tables)
 */

/** Horizontal offset (px) of an indented first line */
const INDENT = 8;
/** Minimum offset (px) of a list item's continuation lines from its bullet */
const HANG = 15;
/** First line of a list item */
const BULLET = /^\s*•/;

/**
 * Merges consecutive lines of the same role into paragraphs. Body paragraphs
 * also break at indented lines; every list item ("•") becomes a block of
 * its own whose Markdown starts with "- ".
 * @param {Line[]} lines
 * @returns {Block[]}
 */
export function toBlocks(lines) {
  /** @type {Block[]} */
  const blocks = [];
  /** @type {Line | null} */
  let previous = null;
  /** @type {Line | null} */
  let previousBody = null;
  /** @type {number | null} left edge of the current list's bullets */
  let bulletLeft = null;
  for (const [index, line] of lines.entries()) {
    const next = lines[index + 1];
    if (line.role === 'body') {
      const sameColumn = previousBody && previousBody.page === line.page && previousBody.column === line.column;
      const finished = previousBody && /[.:!?)“”"]\s*(<\/[bi]>)*\s*$/.test(previousBody.raw);
      // Bold words that continue a sentence ("the <b>Otherworldly Steed</b>
      // stat block") are no run-in heading; labels end with "." or ":".
      if (line.runIn && previousBody && previous === previousBody && /[a-zäöüß,]$/.test(previousBody.text) &&
        !/^\s*(<i>)?<b>[^<]*[.:]\s*<\/b>/.test(line.raw)) {
        line.runIn = false;
      }
      if (BULLET.test(line.text)) {
        // Every list item is a block of its own.
        line.indent = true;
        bulletLeft = line.left;
      } else if (bulletLeft !== null) {
        // Item lines hang about 18px right of the bullet; a line at the
        // margin or at paragraph indent (12px) ends the list.
        if (sameColumn && line.left < bulletLeft + HANG) {
          line.indent = true;
          bulletLeft = null;
        } else if (!sameColumn) {
          bulletLeft = finished ? null : line.left - HANG - 2;
        }
      } else if (
        // The German PDF indents the first line of a paragraph by position
        // instead of leading spaces. Only lines after a finished sentence
        // count; a hanging indent follows an unfinished line.
        sameColumn &&
        previousBody &&
        line.left - previousBody.left >= INDENT &&
        finished &&
        !/^\s*[a-zäöüß]/.test(line.text) &&
        // A run-in heading alone on its line ("Verwenden von ... Grades:")
        !/^\s*(<i>)?<b>[\s\S]*<\/b>(<\/i>)?\s*$/.test(previousBody.raw) &&
        // In a hanging indent the following lines stay indented too.
        !(next && next.role === 'body' && next.page === line.page && next.column === line.column &&
          Math.abs(next.left - line.left) < INDENT / 2)
      ) {
        line.indent = true;
      }
    }
    if (line.role === 'body') previousBody = line;
    // A heading or table ends any list.
    else bulletLeft = null;
    const current = blocks[blocks.length - 1];
    const sameFlow =
      current &&
      previous &&
      current.role === line.role &&
      line.page === previous.page &&
      line.column === previous.column &&
      line.top - previous.top < 40 &&
      !(line.role === 'body' && (line.indent || line.runIn));
    const continuesAcrossColumn =
      current &&
      previous &&
      current.role === 'body' &&
      line.role === 'body' &&
      !line.indent &&
      !line.runIn &&
      (line.page !== previous.page || line.column !== previous.column) &&
      !/[.:!?”"]$/.test(previous.text.trim());
    if (current && (sameFlow || continuesAcrossColumn)) {
      current.text = joinText(current.text, line.text);
      current.raw = joinText(current.raw, line.raw);
      current.lines.push(line);
    } else {
      blocks.push({ role: line.role, page: line.page, text: line.text.trim(), raw: line.raw.trim(), markdown: '', lines: [line] });
    }
    previous = line;
  }
  for (const block of blocks) {
    block.text = toMarkdown(block.text);
    block.markdown = toMarkdown(block.raw);
    if (block.role === 'body' && BULLET.test(block.text)) {
      // List items become Markdown list items.
      block.text = block.text.replace(BULLET, '-').replace(/^-\s+/, '- ');
      block.markdown = block.markdown.replace(/^((?:\*+)?)\s*•\s*/, '- $1');
    }
  }
  return blocks;
}
