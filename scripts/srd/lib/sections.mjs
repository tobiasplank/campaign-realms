// @ts-check
/**
 * Section helpers on top of pdfxml.mjs: find a heading and collect the blocks
 * up to the next heading of the same or a higher level.
 */
import { readLines, toBlocks } from './pdfxml.mjs';

/** @typedef {import('./pdfxml.mjs').Block} Block */

const LEVEL = /** @type {const} */ ({ chapter: 1, h2: 2, h3: 3, h4: 4, h5: 5 });

/** @param {Block} block */
export const headingLevel = (block) => /** @type {Record<string, number>} */ (LEVEL)[block.role] ?? 0;

/** @type {Record<string, Block[]>} */
const cache = {};

/** @param {'en'|'de'} lang */
export function documentBlocks(lang) {
  cache[lang] ??= toBlocks(readLines(new URL(`../.cache/${lang}.xml`, import.meta.url).pathname));
  return cache[lang];
}

/** @param {string} text */
const normalize = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Finds the first heading matching `title` (case and whitespace insensitive)
 * of the given role, starting at index `from`; returns its index or -1.
 * With `withPrice`, only a heading followed by a price in parentheses
 * matches ("Acid" matches "Acid (25 GP)"); this skips rule headings with the
 * same name (the weapon property "Ammunition" vs. the gear "Ammunition (Varies)").
 * @param {Block[]} blocks
 * @param {string} title
 * @param {{ role?: Block['role'], from?: number, to?: number, withPrice?: boolean }} [options]
 */
export function findHeading(blocks, title, { role, from = 0, to = blocks.length, withPrice = false } = {}) {
  const wanted = normalize(title);
  for (let i = from; i < to; i++) {
    const block = blocks[i];
    if (!headingLevel(block)) continue;
    if (role && block.role !== role) continue;
    const text = normalize(block.text);
    if (withPrice ? text.startsWith(`${wanted} (`) : text === wanted) return i;
  }
  return -1;
}

/**
 * Index range [start, end) of the section that starts at heading `index`.
 * @param {Block[]} blocks
 * @param {number} index
 * @param {number} [limit]
 */
export function sectionRange(blocks, index, limit = blocks.length) {
  const level = headingLevel(blocks[index]);
  let end = index + 1;
  while (end < limit) {
    const l = headingLevel(blocks[end]);
    if (l && l <= level) break;
    end++;
  }
  return /** @type {const} */ ([index, end]);
}

/**
 * Section blocks (without the heading itself) for a heading title.
 * @param {'en'|'de'} lang
 * @param {string} title
 * @param {{ role?: Block['role'], within?: readonly [number, number], withPrice?: boolean }} [options]
 */
export function section(lang, title, { role, within, withPrice } = {}) {
  const blocks = documentBlocks(lang);
  const [from, to] = within ?? [0, blocks.length];
  const index = findHeading(blocks, title, { role, from, to, withPrice });
  if (index === -1) throw new Error(`[${lang}] heading not found: ${title}`);
  const range = sectionRange(blocks, index, to);
  return { range, blocks: blocks.slice(range[0] + 1, range[1]) };
}
