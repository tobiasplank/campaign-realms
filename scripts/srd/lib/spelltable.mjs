// @ts-check
/**
 * Reads the subclass spell tables of the SRD PDFs ("Life Domain Spells",
 * "Circle of the Land Spells", ...): a class level per row and a list of
 * spells in italics. One table block may hold several tables (the four land
 * types); each starts with a bold title line, followed by bold header lines.
 *
 * Spell names are resolved to slugs through the spell names of the same
 * language, so a typo or a renamed spell fails the build.
 */

/** @typedef {import('./pdfxml.mjs').Line} Line */

/**
 * @typedef {object} SpellTable
 * @property {string} title
 * @property {{ level: number, names: string[], spells: string[] }[]} rows
 */

const LINE_GAP = 4;

/** @param {string} raw */
const plain = (raw) => raw.replace(/<[^>]+>/g, '');
/** @param {Line} line */
const isBold = (line) => /^\s*(<i>)?<b>[\s\S]*<\/b>(<\/i>)?\s*$/.test(line.raw);

/**
 * Text of one visual line: pieces that touch the previous one ("Cure Wound"
 * + "s,") are glued without a space.
 * @param {Line[]} pieces
 */
function lineText(pieces) {
  let text = '';
  /** @type {Line | null} */
  let previous = null;
  for (const piece of pieces) {
    const value = plain(piece.raw).replace(/\s+$/, '');
    const touches = previous && piece.left <= previous.left + previous.width + 1;
    text = !text ? value.trimStart() : touches || /^\s*,/.test(value) ? text + value.trimStart() : `${text} ${value.trimStart()}`;
    previous = piece;
  }
  return text;
}

/**
 * @param {Line[]} lines  lines of one table block
 * @param {string[]} header  expected header cells, e.g. ["Cleric Level", "Prepared Spells"]
 * @param {Map<string, string>} spellSlugs  spell name -> slug in the table's language
 * @param {string} context
 * @returns {SpellTable[]}
 */
export function parseSpellTables(lines, header, spellSlugs, context) {
  const sorted = [...lines].sort((a, b) => a.top - b.top || a.left - b.left);
  /** @type {Line[][]} */
  const visual = [];
  for (const line of sorted) {
    const current = visual[visual.length - 1];
    if (current && line.top - current[0].top <= LINE_GAP) current.push(line);
    else visual.push([line]);
  }

  /** @type {(SpellTable & { header: string, texts: string[] })[]} */
  const tables = [];
  for (const group of visual) {
    const pieces = group.sort((a, b) => a.left - b.left);
    const current = tables[tables.length - 1];
    if (pieces.every(isBold)) {
      const text = lineText(pieces);
      if (!current || current.rows.length) tables.push({ title: text, header: '', texts: [], rows: [] });
      else current.header = current.header ? `${current.header} ${text}` : text;
      continue;
    }
    if (!current) throw new Error(`${context}: table without title`);
    const [first, ...rest] = pieces;
    if (/^\d+$/.test(plain(first.raw).trim()) && rest.every((piece) => piece.left > first.left + 20)) {
      current.rows.push({ level: Number(plain(first.raw).trim()), names: [], spells: [] });
      current.texts.push(lineText(rest));
    } else {
      if (!current.texts.length) throw new Error(`${context}: spells before the first level`);
      current.texts[current.texts.length - 1] += ` ${lineText(pieces)}`;
    }
  }

  for (const table of tables) {
    // Header cells wrap over lines in any order ("Cleric Prepared Spells" / "Level"),
    // so the header is compared word by word.
    const words = (/** @type {string} */ text) => text.split(/\s+/).filter(Boolean).sort().join(' ');
    const expected = header.join(' ');
    if (words(table.header) !== words(expected)) {
      throw new Error(`${context}: header "${table.header}" is not "${expected}"`);
    }
    table.rows.forEach((row, i) => {
      row.names = table.texts[i].split(/\s*,\s*/).map((name) => name.trim()).filter(Boolean);
      row.spells = row.names.map((name) => {
        const slug = spellSlugs.get(name);
        if (!slug) throw new Error(`${context}: unknown spell "${name}"`);
        return slug;
      });
    });
  }
  return tables.map(({ title, rows }) => ({ title, rows }));
}

/**
 * Markdown of one spell table: title in bold, then a two-column GFM table.
 * @param {SpellTable} table
 * @param {string[]} header
 */
export function spellTableMarkdown(table, header) {
  const rows = table.rows.map((row) => `| ${row.level} | ${row.names.map((name) => `*${name}*`).join(', ')} |`);
  return [`**${table.title}**`, '', `| ${header.join(' | ')} |`, '| --- | --- |', ...rows].join('\n');
}
