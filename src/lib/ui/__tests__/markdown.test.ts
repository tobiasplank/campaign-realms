import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseInline, parseMarkdown, type MarkdownInline } from '../markdown.ts';

/** Plain text of a Markdown source, to find markers the parser leaves behind */
function markdownToPlainText(source: string): string {
  const inline = (nodes: MarkdownInline[]): string => nodes.map((node) => (node.type === 'text' ? node.text : inline(node.children))).join('');
  return parseMarkdown(source)
    .map((block) => {
      if (block.type === 'paragraph') return inline(block.children);
      if (block.type === 'list') return block.items.map(inline).join(' ');
      return [block.header, ...block.rows].map((row) => row.map(inline).join(' ')).join(' ');
    })
    .join(' ');
}

describe('parseMarkdown', () => {
  it('parses paragraphs and joins single line breaks', () => {
    expect(parseMarkdown('First line\nsecond line\n\nNext')).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'First line second line' }] },
      { type: 'paragraph', children: [{ type: 'text', text: 'Next' }] },
    ]);
  });

  it('parses nested emphasis and keeps unmatched markers', () => {
    expect(parseInline('**Bold *and italic*.** rest')).toEqual([
      { type: 'strong', children: [{ type: 'text', text: 'Bold ' }, { type: 'em', children: [{ type: 'text', text: 'and italic' }] }, { type: 'text', text: '.' }] },
      { type: 'text', text: ' rest' },
    ]);
    expect(parseInline('2 * 3 and a lone **')).toEqual([{ type: 'text', text: '2 * 3 and a lone **' }]);
  });

  it('merges list items separated by blank lines into one list', () => {
    const blocks = parseMarkdown('Choose one:\n\n- First\n\n- Second\ncontinued\n\nAfter');
    expect(blocks.map((block) => block.type)).toEqual(['paragraph', 'list', 'paragraph']);
    expect(blocks[1]).toEqual({
      type: 'list',
      items: [[{ type: 'text', text: 'First' }], [{ type: 'text', text: 'Second continued' }]],
    });
  });

  it('parses tables with alignment and pads short rows', () => {
    const [table] = parseMarkdown('| Level | Effect |\n| :---: | ---: |\n| 1 | **One** |\n| 2 |');
    expect(table).toMatchObject({ type: 'table', align: ['center', 'right'] });
    if (table.type !== 'table') throw new Error('not a table');
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0][1]).toEqual([{ type: 'strong', children: [{ type: 'text', text: 'One' }] }]);
    expect(table.rows[1][1]).toEqual([]);
  });

  it('keeps raw HTML as text', () => {
    expect(parseMarkdown('<img src=x onerror=alert(1)>')).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: '<img src=x onerror=alert(1)>' }] },
    ]);
  });

  it('turns Markdown into plain text', () => {
    expect(markdownToPlainText('**Bold.** Text\n\n- a\n\n| A | B |\n| --- | --- |\n| 1 | 2 |')).toBe('Bold. Text a A B 1 2');
  });

  it('leaves no stray markers in SRD texts', () => {
    const problems: string[] = [];
    const walk = (value: unknown, where: string): void => {
      if (Array.isArray(value)) value.forEach((item) => walk(item, where));
      else if (typeof value === 'object' && value !== null) {
        const record = value as Record<string, unknown>;
        if (typeof record.en === 'string') {
          for (const text of Object.values(record)) {
            const plain = markdownToPlainText(String(text));
            if (plain.includes('*') || /^\|/m.test(plain)) problems.push(`${where}: ${plain.match(/.{0,30}\*.{0,30}/)?.[0] ?? plain.slice(0, 60)}`);
          }
        } else for (const [key, item] of Object.entries(record)) walk(item, `${where}.${key}`);
      }
    };
    for (const file of ['classes', 'subclasses', 'species', 'backgrounds', 'feats', 'items', 'spells']) {
      const rows = JSON.parse(readFileSync(new URL(`../../../data/srd/5.2.1/${file}.json`, import.meta.url), 'utf8')) as { slug: string }[];
      for (const row of rows) walk(row, `${file}:${row.slug}`);
    }
    expect(problems).toEqual([]);
  });
});
