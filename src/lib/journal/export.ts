/**
 * Journal export (phase J2): the party journal (with session reports and
 * comments) or the member's private journal as a Markdown file. Built in the
 * browser from what the reader already decrypted; nothing goes to the server.
 */

export interface ExportEntry {
  title: string;
  text: string;
  createdAt: string;
  /** "by Mara", "Session of Dec 12", "In game: ..." and the like, already localized */
  meta: string[];
  comments?: { author: string; createdAt: string; text: string }[];
}

export interface ExportSection {
  heading: string;
  entries: ExportEntry[];
}

export interface ExportDocument {
  title: string;
  /** "Exported on ..." line */
  subtitle: string;
  sections: ExportSection[];
  commentsHeading: string;
  untitled: string;
}

/** Text that starts a Markdown block on its own is escaped, the rest stays as written */
function escapeHeading(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/^([#>*+-]|\d+\.)/, '\\$1');
}

export function journalMarkdown(doc: ExportDocument, formatDate: (iso: string) => string): string {
  const lines: string[] = [`# ${escapeHeading(doc.title)}`, '', `_${doc.subtitle}_`, ''];
  for (const section of doc.sections) {
    if (section.entries.length === 0) continue;
    lines.push(`## ${escapeHeading(section.heading)}`, '');
    for (const entry of section.entries) {
      lines.push(`### ${escapeHeading(entry.title || doc.untitled)}`, '');
      lines.push(`_${[formatDate(entry.createdAt), ...entry.meta].join(' · ')}_`, '');
      if (entry.text) lines.push(entry.text, '');
      if (entry.comments?.length) {
        lines.push(`**${doc.commentsHeading}**`, '');
        for (const comment of entry.comments) {
          lines.push(`> **${escapeHeading(comment.author)}**, ${formatDate(comment.createdAt)}`);
          for (const line of comment.text.split('\n')) lines.push(`> ${line}`);
          lines.push('');
        }
      }
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** File name like "journal-content-test-2026-12-12.md" */
export function exportFileName(prefix: string, campaignTitle: string, now: Date): string {
  const slug = campaignTitle
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${[prefix, slug, now.toISOString().slice(0, 10)].filter(Boolean).join('-')}.md`;
}

export function downloadText(fileName: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
