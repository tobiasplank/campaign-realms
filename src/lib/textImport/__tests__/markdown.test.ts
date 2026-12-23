import { describe, expect, it } from 'vitest';
import { appendMarkdown, docToMarkdown, hasMarkdownTable, inlineNodes, markdownToDoc } from '../markdown';
import { parsePlanDoc } from '../../planning/doc';
import { parseWikiDoc } from '../../wiki/doc';

const SAMPLE = `# The mill

The miller **knows** more than he says.
He lies about *the night*.

## Clues
- Flour on the boots
- A torn [map](https://example.org/map)

3. First
4. Second

> A whisper from the cellar.

---
Done ~~maybe~~.`;

describe('Markdown to documents (plan MCP server, M2)', () => {
  it('reads marks and links, only http(s)', () => {
    expect(inlineNodes('a **b** c')).toEqual([{ type: 'text', text: 'a ' }, { type: 'text', text: 'b', marks: [{ type: 'bold' }] }, { type: 'text', text: ' c' }]);
    expect(inlineNodes('[x](javascript:alert(1))')).toEqual([{ type: 'text', text: '[x](javascript:alert(1))' }]);
  });

  it('builds headings, paragraphs with breaks, lists, quotes and rules', () => {
    const doc = markdownToDoc(SAMPLE);
    expect(doc.content.map((node) => node.type)).toEqual(['heading', 'paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule', 'paragraph']);
    expect(doc.content[1].content?.some((node) => node.type === 'hardBreak')).toBe(true);
    expect(doc.content[4].attrs).toEqual({ start: 3 });
    expect(markdownToDoc('###### Deep').content[0].attrs).toEqual({ level: 4 });
    expect(markdownToDoc('  \n').content).toEqual([{ type: 'paragraph' }]);
  });

  it('passes the strict parsers of planning and codex', () => {
    const doc = markdownToDoc(SAMPLE);
    expect(parsePlanDoc(doc)).not.toBeNull();
    expect(parseWikiDoc(doc)).not.toBeNull();
  });

  it('appends blocks and replaces an empty document', () => {
    expect(appendMarkdown({ content: [{ type: 'paragraph' }] }, 'New').content).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'New' }] }]);
    const kept = { type: 'heading', attrs: { level: 2, id: 'h1' }, content: [{ type: 'text', text: 'Old' }] };
    expect(appendMarkdown({ content: [kept] }, '- one').content).toEqual([kept, { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] }] }]);
  });

  it('reads documents back as Markdown, secrets marked', () => {
    const source = '# Title\n\nSome **bold** and *it* with [a link](https://example.test).\n\n- one\n- two\n\n3. three\n\n> quoted\n\n---';
    expect(docToMarkdown(markdownToDoc(source))).toBe(source);
    const secret = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hidden', marks: [{ type: 'secret', attrs: { audience: 'gm' } }] }] }] };
    expect(docToMarkdown(secret)).toBe('[secret]Hidden[/secret]');
    expect(docToMarkdown(null)).toBe('');
  });
});

describe('Markdown tables (FB-22)', () => {
  const TABLE = 'Who is there:\n| Name | Price |\n|:-----|------:|\n| Ale \\| dark | **2** cp |\n| Bed |\n\nAfter.';

  it('turns a header, its dashes and the lines below into a table', () => {
    const doc = markdownToDoc(TABLE);
    expect(doc.content.map((node) => node.type)).toEqual(['paragraph', 'table', 'paragraph']);
    const [head, first, second] = doc.content[1].content!;
    expect(head.content!.map((cell) => [cell.type, cell.attrs?.align])).toEqual([['tableHeader', 'left'], ['tableHeader', 'right']]);
    expect(first.content![0].content).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'Ale | dark' }] }]);
    expect(first.content![1].content![0].content![0].marks).toEqual([{ type: 'bold' }]);
    // A short line is filled up
    expect(second.content).toHaveLength(2);
    expect(second.content![1].content).toEqual([{ type: 'paragraph' }]);
  });

  it('passes both parsers and comes back as the same Markdown', () => {
    const doc = markdownToDoc(TABLE);
    expect(parsePlanDoc(doc)).toEqual(doc);
    expect(parseWikiDoc(doc)).toEqual(doc);
    expect(markdownToDoc(docToMarkdown(doc))).toEqual(doc);
    const broken = markdownToDoc('| a |\n|---|\n| one<br>two |');
    expect(docToMarkdown(broken)).toContain('one<br>two');
  });

  it('leaves text with bars alone', () => {
    expect(hasMarkdownTable('left | right\nnext line')).toBe(false);
    expect(hasMarkdownTable('a | b\n---')).toBe(false);
    expect(hasMarkdownTable('a | b\n---|---|---')).toBe(false);
    expect(hasMarkdownTable('a | b\n---|---')).toBe(true);
    expect(markdownToDoc('left | right').content).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'left | right' }] }]);
  });

  it('rejects cells outside rows, spans out of range and rows outside tables', () => {
    const cell = (attrs?: object) => ({ type: 'tableCell', ...(attrs ? { attrs } : {}), content: [{ type: 'paragraph' }] });
    const table = (...cells: object[]) => ({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: cells }] }] });
    for (const parse of [parsePlanDoc, parseWikiDoc]) {
      // The editor's defaults are not stored
      expect(parse(table(cell({ colspan: 1, rowspan: 1, colwidth: null, align: null })))).toEqual(table(cell()));
      expect(parse(table(cell({ colspan: 2, align: 'center' })))).toEqual(table(cell({ colspan: 2, align: 'center' })));
      expect(parse(table(cell({ colspan: 0 })))).toBeNull();
      expect(parse(table(cell({ rowspan: 101 })))).toBeNull();
      expect(parse({ type: 'doc', content: [{ type: 'tableRow', content: [cell()] }] })).toBeNull();
      expect(parse({ type: 'doc', content: [{ type: 'table', content: [cell()] }] })).toBeNull();
      expect(parse(table({ type: 'paragraph' }))).toBeNull();
      expect(parse({ type: 'doc', content: [{ type: 'table' }] })).toBeNull();
    }
  });
});
