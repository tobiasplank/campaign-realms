/**
 * Encyclopedia originals (phase E): taking the text of an original over as
 * the DM's own text.
 */
import type { WikiSourceMode } from './entry';
import type { WikiDoc, WikiNode } from './doc';

/** Plain text as wiki paragraphs (taking an original over as own text) */
export function textToWikiNodes(text: string): WikiNode[] {
  return text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const content: WikiNode[] = [];
      block.split('\n').forEach((line, index) => {
        if (index > 0) content.push({ type: 'hardBreak' });
        if (line) content.push({ type: 'text', text: line });
      });
      return { type: 'paragraph', content };
    });
}

/** The DM's text with the original's text before or after it */
export function takeOverText(doc: WikiDoc, text: string, mode: WikiSourceMode): WikiDoc {
  const own = doc.content.filter((node) => !(node.type === 'paragraph' && !node.content?.length));
  const original = textToWikiNodes(text);
  // The original's text goes where it was shown; with 'replace' it follows the DM's text to be edited
  const content = mode === 'after' ? [...original, ...own] : [...own, ...original];
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] };
}

