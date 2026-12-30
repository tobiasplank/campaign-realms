/**
 * A few words about an entry from its rules text, for lists to choose from
 * (redesign, stage 6): the line in italics it opens with, the names of its
 * benefits, or its first sentence. The whole text opens behind "Details".
 */
const plain = (text: string): string => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#|]/g, '').replace(/\s+/g, ' ').trim();

/** A full stop after a single letter belongs to an abbreviation ("z. B."), except behind a number ("1.5 m.") */
const FIRST_SENTENCE = /^.*?(?<!(?<!\d)[\s(]\p{L})[.!?](?=\s+\p{Lu}|$)/u;

export function teaser(markdown: string): string {
  const text = markdown.trim();
  const flavour = /^\*([^*\n]+)\*(?=\s+\p{Lu})/u.exec(text)?.[1];
  if (flavour) return plain(flavour);
  const benefits = [...text.matchAll(/(?:^|\n)\*\*([^*\n]+?)[.:]?\*\*/g)].map(([, name]) => plain(name));
  if (benefits.length > 1) return benefits.join(' · ');
  const first = plain(text.split(/\n\s*\n/, 1)[0] ?? '');
  return FIRST_SENTENCE.exec(first)?.[0] ?? first;
}
