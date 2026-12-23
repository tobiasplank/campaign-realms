/**
 * Markdown to the rich text documents of planning entries and codex
 * articles (plan 20261215_plan_claude_mcp_server.md, M2): the assistant
 * writes Markdown, the apps store ProseMirror-like documents. Only the
 * subset both formats share: headings (levels 1 to 4), paragraphs with line
 * breaks, bullet and numbered lists (one level), quotes, rules, tables,
 * bold, italic, strike and http(s) links. Everything else stays plain text. The
 * result still goes through the module's own strict parser before saving
 * (`parsePlanDoc`, `parseWikiDoc`).
 */

import { isObject, type PlainObject } from '../validate';
import type { CellAlign } from '../wiki/tables';

export interface DocMark {
  type: 'bold' | 'italic' | 'strike' | 'link';
  attrs?: { href: string };
}

export interface DocNode {
  type: string;
  attrs?: { level?: number; start?: number; align?: CellAlign };
  content?: DocNode[];
  text?: string;
  marks?: DocMark[];
}

export interface Doc {
  type: 'doc';
  content: DocNode[];
}

const INLINE = /(\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/;

/** Text with bold, italic, strike and links; nested marks are flattened to the outer one */
export function inlineNodes(text: string): DocNode[] {
  const nodes: DocNode[] = [];
  let rest = text;
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      nodes.push({ type: 'text', text: rest });
      break;
    }
    if (match.index > 0) nodes.push({ type: 'text', text: rest.slice(0, match.index) });
    const [, , bold1, bold2, strike, italic1, italic2, label, href] = match;
    const inner = bold1 ?? bold2 ?? strike ?? italic1 ?? italic2 ?? label ?? '';
    const mark: DocMark = bold1 !== undefined || bold2 !== undefined ? { type: 'bold' } : strike !== undefined ? { type: 'strike' } : label !== undefined ? { type: 'link', attrs: { href } } : { type: 'italic' };
    if (inner) nodes.push({ type: 'text', text: inner, marks: [mark] });
    rest = rest.slice(match.index + match[0].length);
  }
  return nodes;
}

/** Lines of a paragraph joined with hard breaks */
function paragraph(lines: readonly string[]): DocNode {
  const content: DocNode[] = [];
  lines.forEach((line, index) => {
    if (index > 0) content.push({ type: 'hardBreak' });
    content.push(...inlineNodes(line));
  });
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
}

const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s*>\s?(.*)$/;
const TABLE_DASHES = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const CELL_BREAK = /<br\s*\/?>/i;

/** Cells of a table line; `\|` is a bar inside a cell */
function tableCells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'));
}

/** A header line with its line of dashes and as many columns below */
function isTableStart(lines: readonly string[], index: number): boolean {
  const [header, dashes] = [lines[index], lines[index + 1] ?? ''];
  return header.includes('|') && dashes.includes('|') && TABLE_DASHES.test(dashes) && tableCells(header).length === tableCells(dashes).length;
}

/** Whether a text holds a Markdown table (pasting) */
export function hasMarkdownTable(text: string): boolean {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return lines.some((_, index) => isTableStart(lines, index));
}

function tableNode(lines: readonly string[]): DocNode {
  const aligns = tableCells(lines[1]).map((cell): CellAlign | undefined => (cell.endsWith(':') ? (cell.startsWith(':') ? 'center' : 'right') : cell.startsWith(':') ? 'left' : undefined));
  const row = (line: string, type: 'tableHeader' | 'tableCell'): DocNode => {
    const cells = tableCells(line);
    // Short lines are filled up, cells beyond the header are dropped, as Markdown does
    const content = aligns.map((align, column): DocNode => ({ type, ...(align ? { attrs: { align } } : {}), content: [paragraph((cells[column] ?? '').split(CELL_BREAK))] }));
    return { type: 'tableRow', content };
  };
  return { type: 'table', content: [row(lines[0], 'tableHeader'), ...lines.slice(2).map((line) => row(line, 'tableCell'))] };
}

export function markdownToDoc(markdown: string): Doc {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const content: DocNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const text = heading[2].trim();
      content.push(text ? { type: 'heading', attrs: { level: Math.min(heading[1].length, 4) }, content: inlineNodes(text) } : { type: 'heading', attrs: { level: Math.min(heading[1].length, 4) } });
      index += 1;
      continue;
    }
    if (RULE.test(line)) {
      content.push({ type: 'horizontalRule' });
      index += 1;
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && QUOTE.test(lines[index])) {
        quoted.push(QUOTE.exec(lines[index])![1]);
        index += 1;
      }
      const inner = markdownToDoc(quoted.join('\n')).content;
      content.push({ type: 'blockquote', content: inner.length ? inner : [{ type: 'paragraph' }] });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (bullet || numbered) {
      const pattern = bullet ? BULLET : NUMBERED;
      const items: DocNode[] = [];
      while (index < lines.length && pattern.test(lines[index])) {
        const match = pattern.exec(lines[index])!;
        items.push({ type: 'listItem', content: [paragraph([bullet ? match[1] : match[2]])] });
        index += 1;
      }
      const start = numbered ? Number(numbered[1]) : 1;
      content.push(bullet ? { type: 'bulletList', content: items } : { type: 'orderedList', ...(start !== 1 ? { attrs: { start } } : {}), content: items });
      continue;
    }
    if (isTableStart(lines, index)) {
      const first = index;
      index += 2;
      while (index < lines.length && lines[index].includes('|')) index += 1;
      content.push(tableNode(lines.slice(first, index)));
      continue;
    }
    const block: string[] = [];
    while (index < lines.length && lines[index].trim() && !isTableStart(lines, index) && !HEADING.test(lines[index]) && !RULE.test(lines[index]) && !QUOTE.test(lines[index]) && !BULLET.test(lines[index]) && !NUMBERED.test(lines[index])) {
      block.push(lines[index].trim());
      index += 1;
    }
    content.push(paragraph(block));
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

/**
 * A document with the Markdown blocks added at the end; an empty document
 * (one empty paragraph) is replaced. The caller parses the result again.
 */
export function appendMarkdown(doc: { content: readonly unknown[] }, markdown: string): { type: 'doc'; content: unknown[] } {
  const [first] = doc.content;
  const empty = doc.content.length === 1 && typeof first === 'object' && first !== null && 'type' in first && first.type === 'paragraph' && !('content' in first && first.content);
  return { type: 'doc', content: [...(empty ? [] : doc.content), ...markdownToDoc(markdown).content] };
}

const childrenOf = (node: PlainObject): unknown[] => (Array.isArray(node.content) ? node.content : []);

function markedText(node: PlainObject): string {
  let value = typeof node.text === 'string' ? node.text : '';
  const marks = Array.isArray(node.marks) ? node.marks.filter(isObject) : [];
  for (const mark of marks) {
    if (mark.type === 'bold') value = `**${value}**`;
    else if (mark.type === 'italic') value = `*${value}*`;
    else if (mark.type === 'strike') value = `~~${value}~~`;
    else if (mark.type === 'secret') value = `[secret]${value}[/secret]`;
    else if (mark.type === 'link' && isObject(mark.attrs) && typeof mark.attrs.href === 'string') value = `[${value}](${mark.attrs.href})`;
  }
  return value;
}

function inlineMarkdown(nodes: readonly unknown[]): string {
  return nodes
    .filter(isObject)
    .map((node) => (node.type === 'text' ? markedText(node) : node.type === 'hardBreak' ? '\n' : inlineMarkdown(childrenOf(node))))
    .join('');
}

/** A table as Markdown needs a header line; without one the first row takes its place */
function tableMarkdown(node: PlainObject): string {
  const rows = childrenOf(node).filter(isObject).map((row) => childrenOf(row).filter(isObject));
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const cell = (item: PlainObject | undefined) => (item ? childrenOf(item).filter(isObject).flatMap(blockMarkdown).join('\n').replaceAll('|', '\\|').replace(/\n+/g, '<br>') : '');
  const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  const full = (row: readonly PlainObject[]) => line(Array.from({ length: columns }, (_, index) => cell(row[index])));
  const dashes = Array.from({ length: columns }, (_, index) => {
    const attrs = rows[0]?.[index]?.attrs;
    const align = isObject(attrs) ? attrs.align : undefined;
    return align === 'center' ? ':---:' : align === 'right' ? '---:' : align === 'left' ? ':---' : '---';
  });
  return [full(rows[0] ?? []), line(dashes), ...rows.slice(1).map(full)].join('\n');
}

function blockMarkdown(node: PlainObject): string[] {
  const children = childrenOf(node).filter(isObject);
  switch (node.type) {
    case 'heading': {
      const level = isObject(node.attrs) && typeof node.attrs.level === 'number' ? node.attrs.level : 2;
      return [`${'#'.repeat(Math.min(Math.max(level, 1), 6))} ${inlineMarkdown(childrenOf(node))}`];
    }
    case 'paragraph':
      return [inlineMarkdown(childrenOf(node))];
    case 'horizontalRule':
      return ['---'];
    case 'table':
      return [tableMarkdown(node)];
    case 'blockquote':
      return [children.flatMap(blockMarkdown).join('\n\n').split('\n').map((line) => `> ${line}`).join('\n')];
    case 'bulletList':
    case 'orderedList': {
      const start = isObject(node.attrs) && typeof node.attrs.start === 'number' ? node.attrs.start : 1;
      const lines = children.map((item, index) => {
        const marker = node.type === 'bulletList' ? '- ' : `${start + index}. `;
        const body = childrenOf(item).filter(isObject).flatMap(blockMarkdown).join('\n');
        return `${marker}${body.split('\n').join(`\n${' '.repeat(marker.length)}`)}`;
      });
      return [lines.join('\n')];
    }
    default:
      // Other blocks (veiled passages and the like) show their content
      return children.length ? [children.flatMap(blockMarkdown).join('\n\n')] : [inlineMarkdown(childrenOf(node))];
  }
}

/**
 * A planning or codex document as Markdown for reading (the inverse of
 * `markdownToDoc` for its subset); secret passages are marked
 * `[secret]...[/secret]`, other marks and nodes keep their plain text.
 */
export function docToMarkdown(doc: unknown): string {
  if (!isObject(doc)) return '';
  return childrenOf(doc)
    .filter(isObject)
    .flatMap(blockMarkdown)
    .filter((block) => block.trim())
    .join('\n\n');
}
