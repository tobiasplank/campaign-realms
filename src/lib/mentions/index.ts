/**
 * @-mentions (phase M, plan 20261212_plan_alpha_launch section 11).
 *
 * A mention stores a reference, never a name: every reader resolves the
 * name with what they can open, and sees "unknown" otherwise, so a journal
 * entry never reveals the name of a secret place. In plain text fields
 * (journal entries and comments, quest descriptions) a mention is the token
 * `@[<ref>]`; editors show it as a chip.
 *
 * References:
 * - `world:<id>` node of the world register (place, organization, person)
 * - `character:<id>` a character of the campaign
 * - `quest:<id>` a quest
 * - `srd:<monster|spell|item>:<slug>` an SRD entry
 */

export const MENTION_KINDS = ['world', 'character', 'quest', 'srd'] as const;

export const MENTION_SRD_KINDS = ['monster', 'spell', 'item'] as const;
export type MentionSrdKind = (typeof MENTION_SRD_KINDS)[number];

export type MentionRef =
  | { kind: 'world' | 'character' | 'quest'; id: string }
  | { kind: 'srd'; srdKind: MentionSrdKind; slug: string }
  /** A secret passage (src/lib/textFragments), not a mention of something */
  | { kind: 'veil'; id: string };

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const REF_SOURCE = `(?:(?:world|character|quest|veil):${UUID}|srd:(?:monster|spell|item):${SLUG})`;
const REF = new RegExp(`^${REF_SOURCE}$`);
/** `@[ref]` anywhere in a text */
const TOKEN = new RegExp(`@\\[(${REF_SOURCE})\\]`, 'g');

export function parseMentionRef(value: unknown): MentionRef | null {
  if (typeof value !== 'string' || value.length > 120 || !REF.test(value)) return null;
  const [kind, ...rest] = value.split(':');
  if (kind === 'srd') return { kind, srdKind: rest[0] as MentionSrdKind, slug: rest[1] };
  return { kind: kind as 'world' | 'character' | 'quest' | 'veil', id: rest[0] };
}

export const isMentionRef = (value: unknown): value is string => parseMentionRef(value) !== null;

export const mentionToken = (ref: string): string => `@[${ref}]`;

export type MentionSegment = { text: string } | { ref: string };

/** Text and mentions in order; adjacent text stays one segment */
export function splitMentions(text: string): MentionSegment[] {
  const segments: MentionSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) segments.push({ text: text.slice(last, index) });
    segments.push({ ref: match[1] });
    last = index + match[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last) });
  return segments;
}

/** Every distinct reference a text mentions */
export function mentionedRefs(text: string): Set<string> {
  return new Set([...text.matchAll(TOKEN)].map((match) => match[1]));
}

/** The text with each mention replaced (plain text exports, search) */
export function replaceMentions(text: string, nameOf: (ref: string) => string): string {
  return text.replace(TOKEN, (_match, ref: string) => `@${nameOf(ref)}`);
}

/**
 * Where a reference is mentioned: sources (journal entries, quests) whose
 * texts hold it. Computed in the browser from what the reader can open.
 */
export function mentionsOf<T>(ref: string, sources: readonly T[], textsOf: (source: T) => readonly string[]): T[] {
  return sources.filter((source) => textsOf(source).some((text) => mentionedRefs(text).has(ref)));
}

// ---------------------------------------------------------------------------
// Editor documents: paragraphs of text, hard breaks and mention nodes
// ---------------------------------------------------------------------------

export interface MentionInlineNode {
  type: 'text' | 'hardBreak' | 'mention';
  text?: string;
  attrs?: { ref: string };
}

export interface MentionEditorDoc {
  type: 'doc';
  content: { type: 'paragraph'; content?: MentionInlineNode[] }[];
}

/** A plain text with tokens as editor document: one paragraph per line */
export function textToMentionDoc(text: string): MentionEditorDoc {
  const lines = text.split('\n');
  return {
    type: 'doc',
    content: lines.map((line) => {
      const content: MentionInlineNode[] = splitMentions(line).map((segment) => ('ref' in segment ? { type: 'mention', attrs: { ref: segment.ref } } : { type: 'text', text: segment.text }));
      return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
    }),
  };
}

/** Where a place in the plain text (without mentions) lies in the editor document: a line break takes two steps there, one paragraph's end and the next one's start */
export function mentionDocPosition(text: string, offset: number): number {
  const before = text.slice(0, offset);
  return 1 + before.length + (before.split('\n').length - 1);
}

/** The editor document back as plain text with tokens; unknown nodes contribute their text */
export function mentionDocToText(doc: { content?: readonly { content?: readonly { type: string; text?: string; attrs?: Record<string, unknown> }[] }[] }): string {
  return (doc.content ?? [])
    .map((block) =>
      (block.content ?? [])
        .map((node) => {
          if (node.type === 'mention') return typeof node.attrs?.ref === 'string' && isMentionRef(node.attrs.ref) ? mentionToken(node.attrs.ref) : '';
          if (node.type === 'hardBreak') return '\n';
          return node.text ?? '';
        })
        .join(''),
    )
    .join('\n');
}

/** The query of an @ the cursor stands behind ("@gob" gives "gob"), null when none */
export function mentionQuery(textBefore: string): string | null {
  const match = /(?:^|[\s(])@([^\s@[\]]{0,30})$/.exec(textBefore);
  return match ? match[1] : null;
}
