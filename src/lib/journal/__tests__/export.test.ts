import { describe, expect, it } from 'vitest';
import { exportFileName, journalMarkdown } from '../export';

describe('journal export', () => {
  it('writes sections, entries and comments as Markdown', () => {
    const markdown = journalMarkdown(
      {
        title: 'Party journal',
        subtitle: 'Exported on Dec 12',
        commentsHeading: 'Comments',
        untitled: 'Untitled',
        sections: [
          { heading: 'Session of Dec 12', entries: [{ title: '# Bridge', text: 'We crossed.', createdAt: 'A', meta: ['by Mara'], comments: [{ author: 'Bram', createdAt: 'B', text: 'Nice\nwork' }] }] },
          { heading: 'Empty', entries: [] },
          { heading: 'Without session', entries: [{ title: '', text: '', createdAt: 'C', meta: [] }] },
        ],
      },
      (iso) => `d${iso}`,
    );
    expect(markdown).toContain('# Party journal');
    expect(markdown).toContain('### \\# Bridge');
    expect(markdown).toContain('_dA · by Mara_');
    expect(markdown).toContain('> **Bram**, dB\n> Nice\n> work');
    expect(markdown).not.toContain('## Empty');
    expect(markdown).toContain('### Untitled');
    expect(markdown.endsWith('\n')).toBe(true);
  });

  it('builds a safe file name', () => {
    expect(exportFileName('journal', 'Die Zähmung / des Drachen!', new Date('2026-12-12T10:00:00Z'))).toBe('journal-die-zahmung-des-drachen-2026-12-12.md');
  });
});
