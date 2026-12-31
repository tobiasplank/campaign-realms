/**
 * Text of a wiki entry (phase P3): a structured document in the shape of the
 * TipTap / ProseMirror JSON, never HTML. The parser keeps a fixed set of
 * nodes and marks and rejects everything else, so a decrypted document can
 * be rendered with React elements only.
 *
 * Phase P4 adds secret passages: in the editor and in the reader's merged
 * view, text carries a `secret` mark with its fragment id, audience and veil.
 * Stored documents never hold that mark; secret passages are cut out into
 * fragments (secrets.ts) and leave a `veil` / `veilBlock` placeholder when
 * the DM chose to show a veil.
 */
import { isObject, UUID } from '../validate';
import { isCell, parseCellAttrs, type CellAttrs } from './tables';

export const WIKI_DOC_LIMITS = { nodes: 20_000, depth: 24, text: 200_000, href: 2_000 } as const;

export const BLOCK_NODES = ['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'horizontalRule', 'veilBlock', 'table'] as const;
export const INLINE_NODES = ['text', 'hardBreak', 'veil'] as const;
export const MARKS = ['bold', 'italic', 'underline', 'strike', 'link', 'wikiLink', 'secret'] as const;
export type WikiMarkType = (typeof MARKS)[number];

export type WikiVeil = 'hidden' | 'veiled';
export const WIKI_VEILS: readonly WikiVeil[] = ['hidden', 'veiled'];

export interface WikiMark {
  type: WikiMarkType;
  /**
   * `href` for links, `id` (campaign_content id of the entry) for wiki links;
   * `fid` (fragment id), `audience` (audience key) and `veil` for secrets
   */
  attrs?: { href?: string; id?: string; fid?: string; audience?: string; veil?: WikiVeil; hint?: string };
}

/** Steps of a veil's length; never the real length */
export const VEIL_SIZES = [1, 2, 3, 4, 5] as const;

/** Longest text the DM may write on a veil (a tip or a riddle) */
export const VEIL_HINT_MAX = 160;

/** A veil's text: trimmed, at most VEIL_HINT_MAX characters, undefined when empty */
export function cleanVeilHint(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim().slice(0, VEIL_HINT_MAX).trim();
  return text || undefined;
}

/** Number of forms of the stroke (`.realm-veil--v1` to `--v4` in writing.css) */
export const VEIL_VARIANTS = 4;

/** Palette of a veil, stable for its id, so neighbouring veils differ */
export function veilVariant(id: string | null | undefined): number {
  let hash = 0;
  for (const char of id ?? '') hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (hash % VEIL_VARIANTS) + 1;
}
export type VeilSize = (typeof VEIL_SIZES)[number];

export interface WikiNode {
  type: string;
  /** `level` of headings, `start` of ordered lists, `id` (fragment) and `size` of veils, spans and alignment of table cells */
  attrs?: { level?: number; start?: number; id?: string; size?: VeilSize; hint?: string } & CellAttrs;
  content?: WikiNode[];
  text?: string;
  marks?: WikiMark[];
}

export interface WikiDoc {
  type: 'doc';
  content: WikiNode[];
}

export const emptyWikiDoc = (): WikiDoc => ({ type: 'doc', content: [{ type: 'paragraph' }] });

/** Links open in the browser only for web and mail addresses */
export function safeHref(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > WIKI_DOC_LIMITS.href) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:' ? url.href : null;
  } catch {
    return null;
  }
}

type Children = 'block' | 'inline' | 'listItem' | 'row' | 'cell';

/** Children each node may hold; a table row may stay empty when cells above reach into it */
const CHILDREN: Record<string, Children | 'none'> = {
  doc: 'block',
  paragraph: 'inline',
  heading: 'inline',
  bulletList: 'listItem',
  orderedList: 'listItem',
  listItem: 'block',
  blockquote: 'block',
  table: 'row',
  tableRow: 'cell',
  tableHeader: 'block',
  tableCell: 'block',
  horizontalRule: 'none',
  text: 'none',
  hardBreak: 'none',
  veil: 'none',
  veilBlock: 'none',
};

/**
 * Who sees a secret: 'gm' (DM roles only) or a space separated, sorted list
 * of `p:<party id>` and `c:<character id>` tokens.
 */
const AUDIENCE_TOKEN = /^[pc]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const MAX_AUDIENCE_TOKENS = 64;

export function isAudienceKey(value: unknown): value is string {
  if (value === 'gm') return true;
  if (typeof value !== 'string' || value.length === 0) return false;
  const tokens = value.split(' ');
  if (tokens.length > MAX_AUDIENCE_TOKENS || !tokens.every((token) => AUDIENCE_TOKEN.test(token))) return false;
  return tokens.every((token, index) => index === 0 || tokens[index - 1] < token);
}

export interface ParseWikiDocOptions {
  /** Accept `secret` marks (editor output and merged views, never stored text) */
  secrets?: boolean;
}

/**
 * Strict parser: known nodes and marks, attributes in range, size limits.
 * Returns a clean copy (unknown attributes dropped), or null.
 */
export function parseWikiDoc(value: unknown, options: ParseWikiDocOptions = {}): WikiDoc | null {
  const counter = { nodes: 0, text: 0 };

  const parseMarks = (marks: unknown): WikiMark[] | null => {
    if (!Array.isArray(marks) || marks.length === 0 || marks.length > MARKS.length) return null;
    const result: WikiMark[] = [];
    const seen = new Set<string>();
    for (const mark of marks) {
      if (!isObject(mark) || !(MARKS as readonly unknown[]).includes(mark.type) || seen.has(mark.type as string)) return null;
      const type = mark.type as WikiMarkType;
      seen.add(type);
      const attrs = isObject(mark.attrs) ? mark.attrs : {};
      if (type === 'link') {
        const href = safeHref(attrs.href);
        if (!href) return null;
        result.push({ type, attrs: { href } });
      } else if (type === 'wikiLink') {
        if (typeof attrs.id !== 'string' || !UUID.test(attrs.id)) return null;
        result.push({ type, attrs: { id: attrs.id.toLowerCase() } });
      } else if (type === 'secret') {
        if (!options.secrets) return null;
        if (typeof attrs.fid !== 'string' || !UUID.test(attrs.fid) || !isAudienceKey(attrs.audience) || !WIKI_VEILS.includes(attrs.veil as WikiVeil)) return null;
        const hint = attrs.veil === 'veiled' ? cleanVeilHint(attrs.hint) : undefined;
        result.push({ type, attrs: { fid: attrs.fid.toLowerCase(), audience: attrs.audience, veil: attrs.veil as WikiVeil, ...(hint ? { hint } : {}) } });
      } else {
        result.push({ type });
      }
    }
    return result;
  };

  const parseNode = (node: unknown, allowed: Children, depth: number): WikiNode | null => {
    if (!isObject(node) || typeof node.type !== 'string') return null;
    if (++counter.nodes > WIKI_DOC_LIMITS.nodes || depth > WIKI_DOC_LIMITS.depth) return null;
    const type = node.type;
    const fits =
      allowed === 'block'
        ? (BLOCK_NODES as readonly string[]).includes(type) && type !== 'listItem'
        : allowed === 'inline'
          ? (INLINE_NODES as readonly string[]).includes(type)
          : allowed === 'row'
            ? type === 'tableRow'
            : allowed === 'cell'
              ? isCell(type)
              : type === 'listItem' || type === 'veilBlock';
    if (!fits) return null;

    if (type === 'text') {
      if (typeof node.text !== 'string' || node.text.length === 0) return null;
      counter.text += node.text.length;
      if (counter.text > WIKI_DOC_LIMITS.text) return null;
      const result: WikiNode = { type, text: node.text };
      if (node.marks !== undefined && !(Array.isArray(node.marks) && node.marks.length === 0)) {
        const marks = parseMarks(node.marks);
        if (!marks) return null;
        result.marks = marks;
      }
      return result;
    }
    if (node.marks !== undefined && !(Array.isArray(node.marks) && node.marks.length === 0)) return null;

    const result: WikiNode = { type };
    const attrs = isObject(node.attrs) ? node.attrs : {};
    if (type === 'heading') {
      const level = attrs.level;
      if (!Number.isInteger(level) || (level as number) < 1 || (level as number) > 6) return null;
      result.attrs = { level: level as number };
    }
    if (type === 'veil' || type === 'veilBlock') {
      if (typeof attrs.id !== 'string' || !UUID.test(attrs.id) || !VEIL_SIZES.includes(attrs.size as VeilSize)) return null;
      const hint = cleanVeilHint(attrs.hint);
      result.attrs = { id: attrs.id.toLowerCase(), size: attrs.size as VeilSize, ...(hint ? { hint } : {}) };
    }
    if (type === 'orderedList' && attrs.start !== undefined && attrs.start !== null) {
      const start = attrs.start;
      if (!Number.isInteger(start) || (start as number) < 0 || (start as number) > 100_000) return null;
      if (start !== 1) result.attrs = { start: start as number };
    }
    if (isCell(type)) {
      const cell = parseCellAttrs(attrs);
      if (!cell) return null;
      if (Object.keys(cell).length > 0) result.attrs = cell;
    }

    const kind = CHILDREN[type];
    if (kind === 'none') {
      if (node.content !== undefined && !(Array.isArray(node.content) && node.content.length === 0)) return null;
      return result;
    }
    if (node.content === undefined) {
      // Lists and quotes need content; empty paragraphs and headings are fine
      return kind === 'inline' || kind === 'cell' ? result : null;
    }
    if (!Array.isArray(node.content)) return null;
    if (node.content.length === 0) return kind === 'inline' || kind === 'cell' ? result : null;
    const content: WikiNode[] = [];
    for (const child of node.content) {
      const parsed = parseNode(child, kind, depth + 1);
      if (!parsed) return null;
      content.push(parsed);
    }
    result.content = content;
    return result;
  };

  if (!isObject(value) || value.type !== 'doc' || !Array.isArray(value.content) || value.content.length === 0) return null;
  const content: WikiNode[] = [];
  for (const node of value.content) {
    const parsed = parseNode(node, 'block', 1);
    if (!parsed) return null;
    content.push(parsed);
  }
  return { type: 'doc', content };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function walk(nodes: readonly WikiNode[] | undefined, visit: (node: WikiNode) => void): void {
  for (const node of nodes ?? []) {
    visit(node);
    walk(node.content, visit);
  }
}

/** Whether a passage the reader can't open left its veil in the text */
export function holdsVeils(doc: WikiDoc): boolean {
  let found = false;
  walk(doc.content, (node) => {
    if (node.type === 'veil' || node.type === 'veilBlock') found = true;
  });
  return found;
}

/** Plain text of a node */
export function nodeText(node: WikiNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return ' ';
  if (node.type === 'veil' || node.type === 'veilBlock') return '';
  return (node.content ?? []).map(nodeText).join('');
}

/** Plain text of the whole document, blocks separated by spaces (search) */
export function docText(doc: WikiDoc): string {
  const parts: string[] = [];
  walk(doc.content, (node) => {
    if (node.type === 'paragraph' || node.type === 'heading') parts.push(nodeText(node));
  });
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export interface WikiHeading {
  /** Anchor id, unique within the document */
  anchor: string;
  level: number;
  text: string;
}

/** Headings in order, with unique anchors (table of contents) */
export function docHeadings(doc: WikiDoc): WikiHeading[] {
  const result: WikiHeading[] = [];
  const used = new Map<string, number>();
  walk(doc.content, (node) => {
    if (node.type !== 'heading') return;
    const text = nodeText(node).trim();
    if (!text) return;
    const base =
      text
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'section';
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    result.push({ anchor: count === 0 ? base : `${base}-${count + 1}`, level: node.attrs?.level ?? 1, text });
  });
  return result;
}

/** Ids of the entries the text links to */
export function docWikiLinks(doc: WikiDoc): string[] {
  const ids = new Set<string>();
  walk(doc.content, (node) => {
    for (const mark of node.marks ?? []) if (mark.type === 'wikiLink' && mark.attrs?.id) ids.add(mark.attrs.id);
  });
  return [...ids];
}
