// @ts-check
/**
 * Reads the "<Class> Features" tables of the English SRD PDF (levels 1 to 20).
 *
 * The tables are split over both page columns: level, proficiency bonus and
 * class features on the left, counters and spell slots on the right. Rows of
 * both halves share their top position, so a row is every small line within
 * a few pixels of the same top. Feature lists that wrap continue on lines
 * without a level number.
 */
import { joinText } from './pdfxml.mjs';

/** @typedef {import('./pdfxml.mjs').Line} Line */

/**
 * Columns right of "Class Features", in table order:
 * - a counter key (`rages`, `bardic-die`, ...)
 * - `cantrips`, `preparedSpells`
 * - `slots`: the remaining columns are spell slots of levels 1 and up
 * - `pact-count`, `pact-level`: Warlock Pact Magic
 * @typedef {string[]} TableColumns
 */

/**
 * @typedef {object} TableRow
 * @property {number} level
 * @property {number} proficiencyBonus
 * @property {string[]} features   feature names as printed ("Action Surge (two uses)")
 * @property {Record<string, number | string>} counters
 * @property {number} [cantrips]
 * @property {number} [preparedSpells]
 * @property {number[]} [spellSlots]
 * @property {{ count: number, level: number }} [pactSlots]
 */

const LINE_GAP = 4;
const DASH = /^[—–-]$/;

/** Counter value: dice stay text ("d6", "2d6"), bonuses and speeds become numbers ("+2", "+10 ft.") */
function counterValue(/** @type {string} */ token, /** @type {string} */ context) {
  if (/^\d*d\d+$/i.test(token)) return token.toLowerCase();
  const number = token.match(/^\+?(\d+)(?: ft\.)?$/);
  if (!number) throw new Error(`${context}: unexpected counter value "${token}"`);
  return Number(number[1]);
}

function integer(/** @type {string} */ token, /** @type {string} */ context) {
  if (!/^\d+$/.test(token)) throw new Error(`${context}: expected a number, got "${token}"`);
  return Number(token);
}

/**
 * @param {Line[]} lines  all lines of the English PDF
 * @param {string} title  table title, e.g. "Barbarian Features"
 * @param {TableColumns} columns
 * @returns {TableRow[]}
 */
export function parseClassTable(lines, title, columns) {
  const titleLine = lines.find((line) => line.role === 'small' && line.text.trim() === title);
  if (!titleLine) throw new Error(`class table not found: ${title}`);
  const small = lines
    .filter((line) => line.page === titleLine.page && line.role === 'small' && line.top > titleLine.top)
    .sort((a, b) => a.top - b.top || a.left - b.left);
  /** @type {Line[][]} */
  const visual = [];
  for (const line of small) {
    const current = visual[visual.length - 1];
    if (current && line.top - current[0].top <= LINE_GAP) current.push(line);
    else visual.push([line]);
  }

  // Header: every line before the row of level 1. "Class Features" marks
  // the start of the feature column; everything further right is a value.
  const first = visual.findIndex((pieces) => pieces[0].text.trim() === '1');
  if (first < 1) throw new Error(`${title}: no row for level 1`);
  const featureHeader = visual.slice(0, first).flat().find((piece) => piece.text.trim() === 'Class Features');
  if (!featureHeader) throw new Error(`${title}: no "Class Features" header`);
  const valueStart =
    Math.min(...visual.slice(0, first).flat().filter((piece) => piece.left > featureHeader.left + 40).map((piece) => piece.left)) - 30;

  /** @type {TableRow[]} */
  const rows = [];
  /** @type {string} */
  let featureText = '';
  const flush = () => {
    const row = rows[rows.length - 1];
    if (!row) return;
    row.features = DASH.test(featureText.trim()) ? [] : featureText.split(/,\s*/).map((name) => name.trim()).filter(Boolean);
  };
  for (const pieces of visual.slice(first)) {
    const sorted = [...pieces].sort((a, b) => a.left - b.left);
    const startsRow = /^\d+$/.test(sorted[0].text.trim()) && sorted[0].left < featureHeader.left - 40;
    if (!startsRow) {
      // Wrapped feature list
      if (!rows.length || sorted.some((piece) => piece.left >= valueStart)) break;
      featureText = joinText(featureText, sorted.map((piece) => piece.text.trim()).join(' '));
      continue;
    }
    flush();
    const level = integer(sorted[0].text.trim(), title);
    if (level !== rows.length + 1) throw new Error(`${title}: level ${level} after ${rows.length}`);
    const context = `${title} level ${level}`;
    const bonus = sorted[1].text.trim().match(/^\+(\d)$/);
    if (!bonus) throw new Error(`${context}: no proficiency bonus`);
    featureText = sorted
      .slice(2)
      .filter((piece) => piece.left < valueStart)
      .map((piece) => piece.text.trim())
      .join(' ');
    const tokens = sorted
      .filter((piece) => piece.left >= valueStart)
      .flatMap((piece) => piece.text.trim().match(/\+\d+ ft\.|\S+/g) ?? []);

    /** @type {TableRow} */
    const row = { level, proficiencyBonus: Number(bonus[1]), features: [], counters: {} };
    let index = 0;
    for (const column of columns) {
      if (column === 'slots') {
        const slots = tokens.slice(index).map((token) => (DASH.test(token) ? 0 : integer(token, context)));
        while (slots.length && slots[slots.length - 1] === 0) slots.pop();
        if (slots.length) row.spellSlots = slots;
        index = tokens.length;
        continue;
      }
      const token = tokens[index++];
      if (token === undefined) throw new Error(`${context}: missing value for ${column}`);
      if (DASH.test(token)) continue;
      if (column === 'cantrips' || column === 'preparedSpells') row[column] = integer(token, context);
      else if (column === 'pact-count') row.pactSlots = { count: integer(token, context), level: 0 };
      else if (column === 'pact-level') {
        if (!row.pactSlots) throw new Error(`${context}: pact level without slots`);
        row.pactSlots.level = integer(token, context);
      } else row.counters[column] = counterValue(token, context);
    }
    if (index !== tokens.length) throw new Error(`${context}: ${tokens.length - index} unused values`);
    rows.push(row);
    if (level === 20) break;
  }
  flush();
  if (rows.length !== 20) throw new Error(`${title}: ${rows.length} rows`);
  return rows;
}
