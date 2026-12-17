// @ts-check
/**
 * Magic items of SRD 5.2.1 ("Magic Items A–Z", plan
 * documentation/20261217_plan_srd_magic_items.md, phase M1): splits the
 * chapter into one entry per h5 heading and reads the italic type line
 * ("*Armor (Plate Armor), Legendary (Requires Attunement)*") that opens it.
 *
 * Stat blocks printed inside an entry (Giant Fly, Avatar of Death) are left
 * out: they are creatures, not item text; the entry goes on after them.
 */
import { documentBlocks, findHeading, sectionRange } from './sections.mjs';

/** @typedef {import('./pdfxml.mjs').Block} Block */
/** @typedef {import('./pdfxml.mjs').Line} Line */

const CHAPTER = { en: 'Magic Items A–Z', de: 'Magische Gegenstände A–Z' };

/** Last part of a type line: the attunement or the (last) rarity, with a variant in parentheses */
const TYPE_END = {
  en: /Requires Attunement[^)]*\)|(?:Common|Uncommon|Rare|Legendary|Artifact|Varies)(?: \([^)]*\))?/g,
  de: /erfordert Einstimmung[^)]*\)|(?:gewöhnlich|selten|legendär|Artefakt|variiert)(?: \([^)]*\))?/g,
};

/**
 * @typedef {object} ParsedMagicItem
 * @property {string} name        heading text
 * @property {string} typeLine    italic type line, as printed
 * @property {string} lead        rest of the first paragraph after the type line
 * @property {Block[]} blocks     blocks after the first paragraph, up to the next entry
 */

/** @param {'en'|'de'} lang @returns {ParsedMagicItem[]} */
export function parseMagicItems(lang) {
  const blocks = documentBlocks(lang);
  const index = findHeading(blocks, CHAPTER[lang], { role: 'h2' });
  if (index === -1) throw new Error(`[${lang}] heading not found: ${CHAPTER[lang]}`);
  const [from, to] = sectionRange(blocks, index);
  /** @type {ParsedMagicItem[]} */
  const items = [];
  for (let i = from + 1; i < to; i++) {
    if (blocks[i].role !== 'h5') continue;
    /** @type {Block[]} */
    const rest = [];
    let j = i + 2;
    while (j < to && blocks[j].role !== 'h5') {
      if (blocks[j].role === 'h3') {
        j++;
        while (j < to && blocks[j].role !== 'body' && blocks[j].role !== 'h5') j++;
        continue;
      }
      rest.push(blocks[j]);
      j++;
    }
    const first = blocks[i + 1];
    const match = first?.role === 'body' ? /^-?\*([^*]+)\*\s*/.exec(first.markdown) : null;
    if (!match) throw new Error(`[${lang}] ${blocks[i].text}: no type line`);
    const italic = match[1].replace(/\s+/g, ' ').trim();
    // The italic run can go on into an item name that opens the text ("*... Uncommon Sending Stones*")
    const ends = [...italic.matchAll(TYPE_END[lang])];
    const last = ends[ends.length - 1];
    if (!last || last.index === undefined) throw new Error(`[${lang}] ${blocks[i].text}: no rarity in the type line`);
    const cut = last.index + last[0].length;
    const spill = italic.slice(cut).trim();
    const text = first.markdown.slice(match[0].length).trim();
    items.push({
      name: blocks[i].text.replace(/\s+/g, ' ').trim(),
      typeLine: italic.slice(0, cut).trim(),
      lead: spill ? `*${spill}* ${text}` : text,
      blocks: rest,
    });
  }
  return items;
}

/** @typedef {import('./tables.mjs').TableConfig} TableConfig */

const COLUMN_GAP = 15;

/** @param {Line[]} lines @returns {Line[][]} */
function visualLines(lines) {
  const sorted = [...lines].sort((a, b) => a.top - b.top || a.left - b.left);
  /** @type {Line[][]} */
  const out = [];
  for (const line of sorted) {
    const current = out[out.length - 1];
    if (current && line.top - current[0].top <= 4) current.push(line);
    else out.push([line]);
  }
  return out.map((group) => group.sort((a, b) => a.left - b.left));
}

/** @param {string} raw */
const bold = (raw) => /^\s*(<i>)?<b>[\s\S]*<\/b>(<\/i>)?\s*$/.test(raw);

/**
 * Table configuration read from the layout of a table block. The bold lines
 * on top are the header; the first of them is the title when it is a single
 * piece starting at the left edge of the next one. Columns start where the
 * last header line has a cell, and where at least three other lines start
 * (cell text set in bold inside a row, such as a creature name, starts no
 * column). Tables the layout misleads get their configuration in
 * sources/magicitemtables.mjs.
 * @param {Block} block
 * @returns {TableConfig}
 */
export function autoTableConfig(block) {
  const visual = visualLines(block.lines);
  const allBold = (/** @type {Line[]} */ pieces) => pieces.every((piece) => bold(piece.raw) || !piece.text.trim());
  let leading = 0;
  while (leading < visual.length - 1 && allBold(visual[leading])) leading++;
  const title = leading >= 2 && visual[0].length === 1 && Math.abs(visual[0][0].left - visual[1][0].left) <= COLUMN_GAP;
  const headerCount = Math.max(1, leading - (title ? 1 : 0));
  /** @type {{ left: number, count: number, header: boolean }[]} */
  const starts = [];
  const add = (/** @type {number} */ left, /** @type {boolean} */ isHeader) => {
    const near = starts.find((start) => Math.abs(start.left - left) <= COLUMN_GAP);
    if (near) {
      near.count++;
      near.left = Math.min(near.left, left);
      near.header ||= isHeader;
    } else starts.push({ left, count: 1, header: isHeader });
  };
  const body = (title ? 1 : 0) + headerCount;
  for (const piece of visual[body - 1]) add(piece.left, true);
  for (const pieces of visual.slice(body)) for (const piece of pieces) if (!bold(piece.raw)) add(piece.left, false);
  // A single word in the header covers one column only ("Ladungskosten" above right-aligned numbers)
  const words = visual[body - 1].filter((piece) => !/\s/.test(piece.text.trim()));
  const covered = (/** @type {number} */ left) => words.some((piece) => left > piece.left + COLUMN_GAP && left < piece.left + piece.width);
  const columns = starts
    .filter((start) => start.header || (start.count >= 3 && !covered(start.left)))
    .map((start) => start.left)
    .sort((a, b) => a - b);
  // An upper header line ("Charge" above "Cost") may start a little left of its column
  for (const pieces of visual.slice(title ? 1 : 0, body - 1)) {
    for (const piece of pieces) {
      const inside = columns.map((start, i) => ({ start, i })).filter(({ start }) => start > piece.left && start < piece.left + piece.width);
      if (inside.length === 1 && (inside[0].i === 0 || columns[inside[0].i - 1] < piece.left - 6)) columns[inside[0].i] = piece.left;
    }
  }
  return { columns, ...(title ? { title: true } : {}), ...(headerCount > 1 ? { header: headerCount } : {}) };
}

/** @param {string} text */
const escapeCell = (text) => text.replace(/\|/g, '\\|');

/** @param {string[]} header @param {string[][]} rows */
function markdownTable(header, rows) {
  const line = (/** @type {string[]} */ cells) => `| ${cells.map(escapeCell).join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

const BOLD_CELL = /^\*\*(.*)\*\*$/;

/**
 * Markdown of a parsed table. A table whose first row is set in bold had its
 * title taken for the header (the second and third table of one block, as
 * in Bag of Tricks): the header becomes the title again. Tables printed as
 * two equal halves side by side become one table, left half first.
 * @param {import('./tables.mjs').BuiltTable} built
 */
export function magicTableMarkdown(built) {
  /** @type {string[]} */
  const out = [];
  built.tables.forEach((table, n) => {
    let { header, rows } = table;
    let title = n === 0 ? built.title.filter(Boolean).join(' ') : '';
    if (rows.length && rows[0].every((cell) => !cell || BOLD_CELL.test(cell))) {
      title = header.filter(Boolean).join(' ');
      header = rows[0].map((cell) => cell.replace(BOLD_CELL, '$1'));
      rows = rows.slice(1);
    }
    const half = header.length / 2;
    if (Number.isInteger(half) && half > 0 && header.slice(0, half).join('|') === header.slice(half).join('|')) {
      rows = [...rows.map((row) => row.slice(0, half)), ...rows.map((row) => row.slice(half))];
      header = header.slice(0, half);
    }
    if (title) out.push(`**${title}**`);
    out.push(markdownTable(header, rows.filter((row) => row.some(Boolean))));
  });
  return out.join('\n\n');
}

/** Splits the last `count` visual lines (a note below a table) off a block's lines */
export function splitFooter(/** @type {Line[]} */ lines, /** @type {number} */ count) {
  const visual = visualLines(lines);
  const footer = visual.slice(visual.length - count).flat();
  return { lines: lines.filter((line) => !footer.includes(line)), footer };
}

/**
 * Joins consecutive Markdown tables with the same header line (one table the
 * PDF breaks over two columns or pages).
 * @param {string[]} paragraphs
 */
export function joinSplitTables(paragraphs) {
  /** @type {string[]} */
  const out = [];
  for (const paragraph of paragraphs) {
    const last = out[out.length - 1];
    if (last?.startsWith('| ') && paragraph.startsWith('| ')) {
      const [header, , ...rows] = paragraph.split('\n');
      if (last.split('\n')[0] === header) {
        out[out.length - 1] = [last, ...rows].join('\n');
        continue;
      }
    }
    out.push(paragraph);
  }
  return out;
}
