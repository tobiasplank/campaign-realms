// @ts-check
/**
 * Rebuilds tables of the SRD PDFs as GFM Markdown from the positioned lines
 * that pdftohtml produces. The PDFs have no table structure, so every table
 * is described by a small configuration (column starts, title and header
 * lines); all cell texts still come verbatim from the PDF.
 *
 * - Lines are grouped into visual lines (tops within a few pixels).
 * - Each piece belongs to the column whose start is the last one left of it.
 *   A piece that spans several columns ("2–6 The target ...") is split at
 *   whitespace: one token per spanned column, the rest to the last one.
 * - A data row starts with a visual line that fills the first column and at
 *   least one other; other visual lines continue the current row.
 * - A visual line set entirely in bold after the data rows starts a new
 *   table with the same columns (Scrying lists two tables in one box).
 */
import { joinText, toMarkdown } from './pdfxml.mjs';

/** @typedef {import('./pdfxml.mjs').Line} Line */

/**
 * @typedef {object} TableConfig
 * @property {number[]} columns       x position where each column starts
 * @property {boolean} [title]        first visual line is the table title
 * @property {number} [header]        visual lines of the column header (default 1)
 * @property {boolean} [continues]    continues the previous table of the spell
 *                                    (its title and header lines are dropped)
 * @property {Record<string, string[]>} [split]  merged pieces whose cells
 *                                    can't be split at whitespace
 * @property {[number, number][]} [parts]  side-by-side tables: column index
 *                                    ranges [from, to) rendered separately
 */

const TOLERANCE = 6;
const LINE_GAP = 4;

/** Trims a piece, including spaces just inside closing tags ("<b>Rettungswurf- </b>") */
const tidy = (/** @type {string} */ raw) => raw.replace(/\s+((?:<\/[bi]>)+)/g, '$1').trim();

/** @param {string} raw */
const plain = (raw) => raw.replace(/<[^>]+>/g, '').trim();
/** @param {string} raw */
const isBold = (raw) => /^\s*(<i>)?<b>[\s\S]*<\/b>(<\/i>)?\s*$/.test(raw);

/**
 * @param {Line[]} lines
 * @returns {Line[][]}
 */
function visualLines(lines) {
  const sorted = [...lines].sort((a, b) => a.top - b.top || a.left - b.left);
  /** @type {Line[][]} */
  const out = [];
  for (const line of sorted) {
    const current = out[out.length - 1];
    if (current && line.top - current[0].top <= LINE_GAP) current.push(line);
    else out.push([line]);
  }
  return out.map((group) => group.sort((a, b) => a.left - b.left));
}

/**
 * Cells of one visual line: raw markup per column (or undefined).
 * @param {Line[]} pieces
 * @param {TableConfig} config
 * @param {string} context
 */
function cellsOf(pieces, config, context) {
  const columnOf = (/** @type {number} */ x) => {
    let index = 0;
    config.columns.forEach((start, i) => {
      if (x >= start - TOLERANCE) index = i;
    });
    return index;
  };
  /** @type {string[][]} */
  const cells = config.columns.map(() => []);
  for (const piece of pieces) {
    const text = plain(piece.raw);
    if (!text) continue;
    const first = columnOf(piece.left);
    const last = columnOf(piece.left + piece.width);
    const manual = config.split?.[text];
    if (manual) {
      if (manual.join(' ') !== text) throw new Error(`${context}: split ${JSON.stringify(manual)} doesn't match "${text}"`);
      const bold = isBold(piece.raw);
      manual.forEach((cell, i) => cells[first + i].push(bold ? `<b>${cell}</b>` : cell));
      continue;
    }
    if (last > first && text !== '-') {
      // One token per spanned column, the rest to the last one.
      const bold = isBold(piece.raw);
      const tokens = text.split(/\s+/);
      const parts = [...tokens.slice(0, last - first), tokens.slice(last - first).join(' ')].filter(Boolean);
      if (parts.length !== last - first + 1) throw new Error(`${context}: can't split "${text}" into ${last - first + 1} cells`);
      parts.forEach((part, i) => cells[first + i].push(bold ? `<b>${part}</b>` : part));
      continue;
    }
    cells[first].push(tidy(piece.raw));
  }
  return cells.map((list) => (list.length ? list : undefined));
}

/** Pieces of one cell within a visual line; punctuation and lone hyphens attach without a space */
const joinPieces = (/** @type {string[]} */ pieces) =>
  pieces.reduce((text, piece) => {
    if (!text) return piece;
    const bare = plain(piece);
    if (bare === '-' || /^[).,:;]/.test(bare)) return text.replace(/\s+$/, '') + piece.trimStart();
    return `${text} ${piece}`;
  }, '');

/** @param {string} text */
const escapeCell = (text) => text.replace(/\|/g, '\\|');

/**
 * @param {string[]} header
 * @param {string[][]} rows
 */
function markdownTable(header, rows) {
  const line = (/** @type {string[]} */ cells) => `| ${cells.map(escapeCell).join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

/**
 * @typedef {object} BuiltTable
 * @property {(string | undefined)[]} title  title text per column (empty without a title)
 * @property {{ header: string[], rows: string[][] }[]} tables
 */

/**
 * Parses one table block.
 * @param {Line[]} lines
 * @param {TableConfig} config
 * @param {string} context
 * @returns {BuiltTable}
 */
export function parseTable(lines, config, context) {
  const visual = visualLines(lines);
  let index = 0;
  /** @type {(string | undefined)[]} */
  let title = [];
  if (config.title) {
    // Titles span their table: placed by their left edge only, never split.
    /** @type {string[][]} */
    const cells = config.columns.map(() => []);
    for (const piece of visual[0]) {
      let column = 0;
      config.columns.forEach((start, i) => {
        if (piece.left >= start - TOLERANCE) column = i;
      });
      cells[column].push(tidy(piece.raw));
    }
    title = cells.map((cell) => (cell.length ? toMarkdown(joinPieces(cell)).replace(/^\*\*(.*)\*\*$/, '$1') : undefined));
    index = 1;
  }
  const headerCount = config.header ?? 1;

  /** @type {{ header: string[], rows: string[][] }[]} */
  const tables = [];
  /** @param {Line[][]} headerLines */
  const startTable = (headerLines) => {
    /** @type {string[]} */
    const header = config.columns.map(() => '');
    for (const pieces of headerLines) {
      cellsOf(pieces, config, context).forEach((cell, i) => {
        if (cell) header[i] = joinText(header[i], joinPieces(cell));
      });
    }
    tables.push({ header: header.map((cell) => toMarkdown(cell).replace(/^\*\*(.*)\*\*$/, '$1')), rows: [] });
  };
  startTable(visual.slice(index, index + headerCount));
  index += headerCount;

  /** @type {string[] | null} */
  let row = null;
  for (; index < visual.length; index++) {
    const pieces = visual[index];
    const table = tables[tables.length - 1];
    if (table.rows.length && pieces.every((piece) => isBold(piece.raw) || plain(piece.raw) === '')) {
      startTable(visual.slice(index, index + headerCount));
      index += headerCount - 1;
      row = null;
      continue;
    }
    const cells = cellsOf(pieces, config, context);
    const filled = cells.filter(Boolean).length;
    if (cells[0] && filled > 1) {
      row = config.columns.map(() => '');
      table.rows.push(row);
    }
    if (!row) throw new Error(`${context}: text before the first row: ${pieces.map((p) => plain(p.raw)).join(' ')}`);
    const current = row;
    cells.forEach((cell, i) => {
      if (cell) current[i] = joinText(current[i], joinPieces(cell));
    });
  }
  for (const table of tables) table.rows = table.rows.map((cells) => cells.map((cell) => toMarkdown(cell)));
  return { title, tables };
}

/**
 * Markdown for a built table, split into side-by-side parts when configured.
 * @param {BuiltTable} built
 * @param {TableConfig} config
 */
export function tableMarkdown(built, config) {
  const parts = config.parts ?? [[0, config.columns.length]];
  /** @type {string[]} */
  const blocks = [];
  built.tables.forEach((table, n) => {
    for (const [from, to] of parts) {
      const title = n === 0 ? built.title.slice(from, to).filter(Boolean).join(' ') : '';
      if (title) blocks.push(`**${title}**`);
      const rows = table.rows.map((row) => row.slice(from, to)).filter((row) => row.some((cell) => cell));
      blocks.push(markdownTable(table.header.slice(from, to), rows));
    }
  });
  return blocks.join('\n\n');
}
