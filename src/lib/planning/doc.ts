/**
 * Text of a planning entry (phase P): a structured document in the shape of
 * the TipTap / ProseMirror JSON, never HTML, like the wiki text
 * (lib/wiki/doc.ts) but with two additions:
 *
 * - Every heading carries a stable `id` (8 characters), given when it is
 *   created and kept when it is renamed. Sections are addressed by it.
 * - `planLink` marks point at another entry, optionally at one of its
 *   sections: `plan:<entryId>#<headingId>`.
 *
 * Tables have the same shape as in the wiki (lib/wiki/tables.ts).
 */
import { safeHref } from '../wiki/doc';
import { isCell, parseCellAttrs, type CellAttrs } from '../wiki/tables';
import { isObject, UUID } from '../validate';

export const PLAN_DOC_LIMITS = { nodes: 20_000, depth: 24, text: 200_000 } as const;

const BLOCKS = ['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule', 'table'] as const;
const INLINES = ['text', 'hardBreak'] as const;
export const PLAN_MARKS = ['bold', 'italic', 'underline', 'strike', 'link', 'planLink'] as const;
export type PlanMarkType = (typeof PLAN_MARKS)[number];

export interface PlanMark {
  type: PlanMarkType;
  /** `href` for links; `entry` and optionally `heading` for plan links */
  attrs?: { href?: string; entry?: string; heading?: string };
}

export interface PlanNode {
  type: string;
  /** `level` and `id` of headings, `start` of ordered lists, spans and alignment of table cells */
  attrs?: { level?: number; id?: string; start?: number } & CellAttrs;
  content?: PlanNode[];
  text?: string;
  marks?: PlanMark[];
}

export interface PlanDoc {
  type: 'doc';
  content: PlanNode[];
}

export const HEADING_ID = /^[0-9a-z]{8}$/;

type Children = 'inline' | 'block' | 'listItem' | 'row' | 'cell';

/** Kind of children a node takes; a row may stay empty when cells above reach into it */
const CHILDREN: Record<string, Children | 'none'> = {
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
  hardBreak: 'none',
};

export const emptyPlanDoc = (): PlanDoc => ({ type: 'doc', content: [{ type: 'paragraph' }] });

/** A new heading id: 8 random characters of 0-9 and a-z */
export function newHeadingId(): string {
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => alphabet[byte % alphabet.length]).join('');
}

/**
 * Strict parser: known nodes and marks, attributes in range, size limits.
 * Headings without an id are accepted (fresh editor output); ensureHeadingIds
 * gives them one before saving. Returns a clean copy, or null.
 */
export function parsePlanDoc(value: unknown): PlanDoc | null {
  const counter = { nodes: 0, text: 0 };

  const parseMarks = (marks: unknown): PlanMark[] | null => {
    if (!Array.isArray(marks) || marks.length === 0 || marks.length > PLAN_MARKS.length) return null;
    const result: PlanMark[] = [];
    const seen = new Set<string>();
    for (const mark of marks) {
      if (!isObject(mark) || !(PLAN_MARKS as readonly unknown[]).includes(mark.type) || seen.has(mark.type as string)) return null;
      const type = mark.type as PlanMarkType;
      seen.add(type);
      const attrs = isObject(mark.attrs) ? mark.attrs : {};
      if (type === 'link') {
        const href = safeHref(attrs.href);
        if (!href) return null;
        result.push({ type, attrs: { href } });
      } else if (type === 'planLink') {
        if (typeof attrs.entry !== 'string' || !UUID.test(attrs.entry)) return null;
        if (attrs.heading !== undefined && attrs.heading !== null && (typeof attrs.heading !== 'string' || !HEADING_ID.test(attrs.heading))) return null;
        result.push({ type, attrs: { entry: attrs.entry.toLowerCase(), ...(typeof attrs.heading === 'string' ? { heading: attrs.heading } : {}) } });
      } else {
        result.push({ type });
      }
    }
    return result;
  };

  const parseNode = (node: unknown, allowed: Children, depth: number): PlanNode | null => {
    if (!isObject(node) || typeof node.type !== 'string') return null;
    if (++counter.nodes > PLAN_DOC_LIMITS.nodes || depth > PLAN_DOC_LIMITS.depth) return null;
    const type = node.type;
    const fits = allowed === 'block' ? (BLOCKS as readonly string[]).includes(type) : allowed === 'inline' ? (INLINES as readonly string[]).includes(type) : allowed === 'row' ? type === 'tableRow' : allowed === 'cell' ? isCell(type) : type === 'listItem';
    if (!fits) return null;

    if (type === 'text') {
      if (typeof node.text !== 'string' || node.text.length === 0) return null;
      counter.text += node.text.length;
      if (counter.text > PLAN_DOC_LIMITS.text) return null;
      const result: PlanNode = { type, text: node.text };
      if (node.marks !== undefined && !(Array.isArray(node.marks) && node.marks.length === 0)) {
        const marks = parseMarks(node.marks);
        if (!marks) return null;
        result.marks = marks;
      }
      return result;
    }
    if (node.marks !== undefined && !(Array.isArray(node.marks) && node.marks.length === 0)) return null;

    const result: PlanNode = { type };
    const attrs = isObject(node.attrs) ? node.attrs : {};
    if (type === 'heading') {
      const level = attrs.level;
      if (!Number.isInteger(level) || (level as number) < 1 || (level as number) > 4) return null;
      if (attrs.id !== undefined && attrs.id !== null && (typeof attrs.id !== 'string' || !HEADING_ID.test(attrs.id))) return null;
      result.attrs = { level: level as number, ...(typeof attrs.id === 'string' ? { id: attrs.id } : {}) };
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
    if (node.content === undefined || (Array.isArray(node.content) && node.content.length === 0)) return kind === 'inline' || kind === 'cell' ? result : null;
    if (!Array.isArray(node.content)) return null;
    const content: PlanNode[] = [];
    for (const child of node.content) {
      const parsed = parseNode(child, kind, depth + 1);
      if (!parsed) return null;
      content.push(parsed);
    }
    result.content = content;
    return result;
  };

  if (!isObject(value) || value.type !== 'doc' || !Array.isArray(value.content) || value.content.length === 0) return null;
  const content: PlanNode[] = [];
  for (const node of value.content) {
    const parsed = parseNode(node, 'block', 1);
    if (!parsed) return null;
    content.push(parsed);
  }
  return { type: 'doc', content };
}

function walk(nodes: readonly PlanNode[] | undefined, visit: (node: PlanNode) => void): void {
  for (const node of nodes ?? []) {
    visit(node);
    walk(node.content, visit);
  }
}

/** Gives headings without an id (or with a duplicate) a fresh one; returns a copy */
export function ensureHeadingIds(doc: PlanDoc, newId: () => string = newHeadingId): PlanDoc {
  const used = new Set<string>();
  const fix = (node: PlanNode): PlanNode => {
    const copy: PlanNode = { ...node, ...(node.content ? { content: node.content.map(fix) } : {}) };
    if (node.type === 'heading') {
      let id = node.attrs?.id;
      while (!id || used.has(id)) id = newId();
      used.add(id);
      copy.attrs = { ...node.attrs, id };
    }
    return copy;
  };
  return { type: 'doc', content: doc.content.map(fix) };
}

export function planNodeText(node: PlanNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return ' ';
  return (node.content ?? []).map(planNodeText).join('');
}

/** Plain text of the document (search) */
export function planDocText(doc: PlanDoc): string {
  const parts: string[] = [];
  walk(doc.content, (node) => {
    if (node.type === 'paragraph' || node.type === 'heading') parts.push(planNodeText(node));
  });
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export interface PlanHeading {
  id: string;
  level: number;
  text: string;
}

/** Sections of the document in order (headings with an id and text) */
export function planHeadings(doc: PlanDoc): PlanHeading[] {
  const result: PlanHeading[] = [];
  walk(doc.content, (node) => {
    const text = node.type === 'heading' ? planNodeText(node).trim() : '';
    if (node.type === 'heading' && node.attrs?.id && text) result.push({ id: node.attrs.id, level: node.attrs.level ?? 1, text });
  });
  return result;
}

export interface PlanLinkTarget {
  entry: string;
  heading: string | null;
}

/** Entries and sections the text links to, each once */
export function planLinks(doc: PlanDoc): PlanLinkTarget[] {
  const seen = new Map<string, PlanLinkTarget>();
  walk(doc.content, (node) => {
    for (const mark of node.marks ?? []) {
      if (mark.type !== 'planLink' || !mark.attrs?.entry) continue;
      const target = { entry: mark.attrs.entry, heading: mark.attrs.heading ?? null };
      seen.set(`${target.entry}#${target.heading ?? ''}`, target);
    }
  });
  return [...seen.values()];
}

/** DOM id of a section, for jumping to it */
export const sectionAnchor = (entryId: string, headingId: string): string => `plan-${entryId.slice(-12)}-${headingId}`;
