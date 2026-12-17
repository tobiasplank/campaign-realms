import { describe, expect, it } from 'vitest';
import { appendMarkdown, docToMarkdown, inlineNodes, markdownToDoc } from '../markdown';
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
