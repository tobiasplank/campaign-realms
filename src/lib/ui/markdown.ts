/**
 * Minimal Markdown parser for rules texts (SRD descriptions and campaign
 * content). It returns a small syntax tree that the renderer turns into
 * React elements, so no HTML string is ever built or injected.
 *
 * Supported (the subset the SRD import produces):
 * - paragraphs separated by blank lines; single line breaks become spaces
 * - `**strong**` and `*emphasis*`, nestable
 * - bullet lists (`- item`); items separated by blank lines form one list
 * - GFM tables with an alignment row (`| --- | :---: | ---: |`)
 *
 * Everything else, including raw HTML, stays plain text.
 */

export type MarkdownInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: MarkdownInline[] }
  | { type: 'em'; children: MarkdownInline[] };

export type TableAlign = 'left' | 'center' | 'right' | null;

export type MarkdownBlock =
  | { type: 'paragraph'; children: MarkdownInline[] }
  | { type: 'list'; items: MarkdownInline[][] }
  | { type: 'table'; align: TableAlign[]; header: MarkdownInline[][]; rows: MarkdownInline[][][] };

const ALIGN_CELL = /^:?-{3,}:?$/;

/** Cells of a table row: `| a | b |` -> ['a', 'b'] */
function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|')) row = row.slice(0, -1);
  return row.split('|').map((cell) => cell.trim());
}

function alignOf(cell: string): TableAlign {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  if (left) return 'left';
  return null;
}

function parseTable(lines: string[]): MarkdownBlock | null {
  if (lines.length < 2) return null;
  const header = splitRow(lines[0]);
  const alignRow = splitRow(lines[1]);
  if (!alignRow.every((cell) => ALIGN_CELL.test(cell))) return null;
  const width = header.length;
  const pad = (cells: string[]) => Array.from({ length: width }, (_, index) => cells[index] ?? '');
  return {
    type: 'table',
    align: pad(alignRow).map(alignOf),
    header: header.map(parseInline),
    rows: lines.slice(2).map((line) => pad(splitRow(line)).map(parseInline)),
  };
}

export function parseMarkdown(source: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const chunks = source
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
  for (const chunk of chunks) {
    const lines = chunk.split('\n').map((line) => line.trim());
    if (lines.every((line) => line.startsWith('|'))) {
      const table = parseTable(lines);
      if (table) {
        blocks.push(table);
        continue;
      }
    }
    if (lines[0].startsWith('- ')) {
      const items: string[] = [];
      for (const line of lines) {
        if (line.startsWith('- ')) items.push(line.slice(2));
        else items[items.length - 1] += ` ${line}`;
      }
      const previous = blocks[blocks.length - 1];
      const parsed = items.map(parseInline);
      if (previous?.type === 'list') previous.items.push(...parsed);
      else blocks.push({ type: 'list', items: parsed });
      continue;
    }
    blocks.push({ type: 'paragraph', children: parseInline(lines.join(' ')) });
  }
  return blocks;
}

/** Inline emphasis; unmatched markers stay text */
export function parseInline(text: string): MarkdownInline[] {
  const result: MarkdownInline[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer) result.push({ type: 'text', text: buffer });
    buffer = '';
  };
  let index = 0;
  while (index < text.length) {
    if (text.startsWith('**', index)) {
      const end = text.indexOf('**', index + 2);
      if (end > index + 2) {
        flush();
        result.push({ type: 'strong', children: parseInline(text.slice(index + 2, end)) });
        index = end + 2;
        continue;
      }
    } else if (text[index] === '*' && text[index + 1] !== undefined && text[index + 1] !== ' ') {
      const end = closingEmphasis(text, index + 1);
      if (end > index + 1) {
        flush();
        result.push({ type: 'em', children: parseInline(text.slice(index + 1, end)) });
        index = end + 1;
        continue;
      }
    }
    buffer += text[index];
    index++;
  }
  flush();
  return result;
}

/** Index of the `*` closing an emphasis that starts at `from`, skipping `**` pairs */
function closingEmphasis(text: string, from: number): number {
  let index = from;
  while (index < text.length) {
    if (text.startsWith('**', index)) {
      const end = text.indexOf('**', index + 2);
      if (end === -1) return -1;
      index = end + 2;
      continue;
    }
    if (text[index] === '*' && text[index - 1] !== ' ') return index;
    index++;
  }
  return -1;
}

/** Plain text of a Markdown source, for search and short previews */
export function markdownToPlainText(source: string): string {
  const inline = (nodes: MarkdownInline[]): string =>
    nodes.map((node) => (node.type === 'text' ? node.text : inline(node.children))).join('');
  return parseMarkdown(source)
    .map((block) => {
      if (block.type === 'paragraph') return inline(block.children);
      if (block.type === 'list') return block.items.map(inline).join(' ');
      return [block.header, ...block.rows].map((row) => row.map(inline).join(' ')).join(' ');
    })
    .join(' ');
}
