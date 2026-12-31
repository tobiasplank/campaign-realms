/**
 * Texts of content as two versions are shown side by side (own content and
 * the version history, redesign stage 10): without the marks of the
 * formatting, and with the part that differs, so a long text shows at once
 * what changed in it.
 */

/** The text without headings, bold, italics and the addresses of links; pairs only, a lone star stays */
export const withoutMarks = (text: string): string =>
  text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/(?<![\p{L}\p{N}*])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?![\p{L}\p{N}*])/gu, '$1')
    .replace(/(?<![\p{L}\p{N}_])_([^_\s](?:[^_\n]*[^_\s])?)_(?![\p{L}\p{N}_])/gu, '$1');

const bareWords = (text: string): string => withoutMarks(text).replace(/\s+/g, ' ').trim();

/** Whether two different texts read alike: only marks, line breaks or spaces differ */
export const onlyFormattingDiffers = (text: string, against: string): boolean => text !== against && bareWords(text) === bareWords(against);

export interface ShownParts {
  before: string;
  /** What `against` has differently, whole words; empty when only something is missing here */
  changed: string;
  after: string;
}

/** Splits a text around the words between the first and the last difference to another one */
export function changedPart(text: string, against: string): ShownParts {
  const words = text.split(/(\s+)/);
  const others = against.split(/(\s+)/);
  const most = Math.min(words.length, others.length);
  let start = 0;
  while (start < most && words[start] === others[start]) start += 1;
  let end = 0;
  while (end < most - start && words[words.length - 1 - end] === others[others.length - 1 - end]) end += 1;
  return { before: words.slice(0, start).join(''), changed: words.slice(start, words.length - end).join(''), after: words.slice(words.length - end).join('') };
}
