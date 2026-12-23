/**
 * Secret passages of wiki text (phase P4). The server can't filter
 * encrypted text, so every passage with its own audience is cut out of the
 * entry's text and stored as a fragment row of its own, readable only by
 * that audience. The text keeps a veil placeholder where the DM chose to
 * show one; hidden passages leave nothing behind.
 *
 * Fragments find their place again through an anchor: the path and offset
 * in the stored text plus up to 32 characters before and after. When the
 * text changed in between (a player with write access edited it), the
 * context finds the spot again; failing that, the passage goes to the end.
 */
import { cleanVeilHint, isAudienceKey, nodeText, parseWikiDoc, WIKI_VEILS, type VeilSize, type WikiDoc, type WikiNode, type WikiVeil } from './doc';
import { parseRelations, type WikiGallerySlot, type WikiPayload, type WikiRelation } from './entry';
import { parseWikiImage, type WikiImage } from './images';
import { isObject, UUID } from '../validate';
import { isTableFrame } from './tables';

const CONTEXT = 32;
/** Inline placeholders and line breaks count as one character */
const VEIL_UNIT = '￼';
const BREAK_UNIT = '\n';

export interface WikiAnchor {
  /** Child indices from the document down to the container (block) or text block (inline) */
  path: number[];
  /** Child index (block) or character offset (inline) */
  offset: number;
  before: string;
  after: string;
}

/**
 * What a fragment row stores (its id is the row id). `inline` and `block`
 * are text passages; `links` holds relations only its audience knows of;
 * `image` is a gallery image, its anchor offset the place in the gallery.
 */
export interface WikiFragmentPayload {
  v: 1;
  /** campaign_content id of the entry */
  entryId: string;
  audience: string;
  veil: WikiVeil;
  /** Text on the veil (tip or riddle), shown to everyone outside the audience */
  hint?: string;
  part: 'inline' | 'block' | 'links' | 'image';
  /** Order of fragments at the same place */
  seq: number;
  anchor: WikiAnchor;
  /** Text of `inline` and `block` fragments, empty otherwise */
  content: WikiNode[];
  relations?: WikiRelation[];
  image?: WikiImage;
}

export const NO_ANCHOR: WikiAnchor = { path: [], offset: 0, before: '', after: '' };

export interface WikiFragment extends Omit<WikiFragmentPayload, 'v' | 'entryId'> {
  id: string;
}

type Secret = { fid: string; audience: string; veil: WikiVeil; hint?: string };

function secretOf(node: WikiNode): Secret | null {
  const mark = node.marks?.find((candidate) => candidate.type === 'secret');
  const attrs = mark?.attrs;
  return attrs?.fid && attrs.audience && attrs.veil ? { fid: attrs.fid, audience: attrs.audience, veil: attrs.veil, ...(attrs.hint ? { hint: attrs.hint } : {}) } : null;
}

function stripSecret(node: WikiNode): WikiNode {
  const copy: WikiNode = { ...node };
  if (node.marks) {
    const marks = node.marks.filter((mark) => mark.type !== 'secret');
    if (marks.length > 0) copy.marks = marks;
    else delete copy.marks;
  }
  if (node.content) copy.content = node.content.map(stripSecret);
  return copy;
}

function addSecret(node: WikiNode, secret: Secret): WikiNode {
  const copy: WikiNode = { ...node };
  if (node.type === 'text') copy.marks = [...(node.marks ?? []).filter((mark) => mark.type !== 'secret'), { type: 'secret', attrs: { fid: secret.fid, audience: secret.audience, veil: secret.veil, ...(secret.hint ? { hint: secret.hint } : {}) } }];
  if (node.content) copy.content = node.content.map((child) => addSecret(child, secret));
  return copy;
}

const isTextblock = (node: WikiNode | undefined) => node?.type === 'paragraph' || node?.type === 'heading';
const isList = (node: WikiNode | undefined) => node?.type === 'bulletList' || node?.type === 'orderedList';

const unitOf = (node: WikiNode) => (node.type === 'text' ? (node.text ?? '') : node.type === 'veil' ? VEIL_UNIT : BREAK_UNIT);
const unitsOf = (nodes: readonly WikiNode[] | undefined) => (nodes ?? []).map(unitOf).join('');

export function veilSize(length: number): VeilSize {
  return length <= 24 ? 1 : length <= 80 ? 2 : length <= 240 ? 3 : length <= 800 ? 4 : 5;
}

/** The secret covering every character of a node, or null (no text, mixed, or placeholders inside) */
function fullSecret(node: WikiNode): Secret | null {
  let found: Secret | null = null;
  let text = false;
  let mixed = false;
  const visit = (current: WikiNode) => {
    if (mixed) return;
    if (current.type === 'text') {
      text = true;
      const secret = secretOf(current);
      if (!secret || (found && found.fid !== secret.fid)) mixed = true;
      else found ??= secret;
    } else if (current.type === 'veil' || current.type === 'veilBlock') {
      mixed = true;
    }
    for (const child of current.content ?? []) visit(child);
  };
  visit(node);
  return text && !mixed ? found : null;
}

// ---------------------------------------------------------------------------
// Splitting (saving)
// ---------------------------------------------------------------------------

export interface SplitWikiDoc {
  /** Text without secrets, with veil placeholders */
  main: WikiDoc;
  fragments: WikiFragment[];
}

/**
 * Cuts the secret passages out of an edited document. Consecutive blocks
 * fully inside one secret become one block fragment; other secret runs
 * become inline fragments. A fragment id appears once: a second run with the
 * same id (the editor split a passage) gets `newId()`, as does an id in
 * `reserved` (fragments of other entries, e.g. after copying text).
 */
export function splitWikiDoc(doc: WikiDoc, newId: () => string, reserved: ReadonlySet<string> = new Set()): SplitWikiDoc {
  const fragments: WikiFragment[] = [];
  const used = new Set<string>();
  const takeId = (fid: string) => {
    const id = used.has(fid) || reserved.has(fid) ? newId() : fid;
    used.add(id);
    return id;
  };
  let seq = 0;

  const inline = (nodes: readonly WikiNode[], path: number[]): WikiNode[] => {
    const out: WikiNode[] = [];
    const placed: WikiFragment[] = [];
    let units = '';
    let index = 0;
    while (index < nodes.length) {
      const node = nodes[index];
      const secret = node.type === 'text' ? secretOf(node) : null;
      if (!secret) {
        out.push(node);
        units += unitOf(node);
        index++;
        continue;
      }
      const run: WikiNode[] = [];
      while (index < nodes.length && nodes[index].type === 'text' && secretOf(nodes[index])?.fid === secret.fid) {
        run.push(stripSecret(nodes[index]));
        index++;
      }
      const id = takeId(secret.fid);
      const fragment: WikiFragment = {
        id,
        audience: secret.audience,
        veil: secret.veil,
        ...(secret.veil === 'veiled' && secret.hint ? { hint: secret.hint } : {}),
        part: 'inline',
        seq: seq++,
        anchor: { path, offset: units.length, before: units.slice(-CONTEXT), after: '' },
        content: run,
      };
      fragments.push(fragment);
      placed.push(fragment);
      if (secret.veil === 'veiled') {
        out.push({ type: 'veil', attrs: { id, size: veilSize(run.map(nodeText).join('').length), ...(secret.hint ? { hint: secret.hint } : {}) } });
        units += VEIL_UNIT;
      }
    }
    for (const fragment of placed) {
      const start = fragment.anchor.offset + (fragment.veil === 'veiled' ? 1 : 0);
      fragment.anchor.after = units.slice(start, start + CONTEXT);
    }
    return out;
  };

  const descend = (node: WikiNode, path: number[]): WikiNode => {
    if (isTextblock(node)) {
      if (!node.content) return node;
      const content = inline(node.content, path);
      const copy: WikiNode = { ...node };
      if (content.length > 0) copy.content = content;
      else delete copy.content;
      return copy;
    }
    if (!node.content) return node;
    // Rows and cells stay where they are; only what stands inside a cell is cut out
    if (isTableFrame(node.type)) return { ...node, content: node.content.map((child, index) => descend(child, [...path, index])) };
    const content = blocks(node.content, path);
    if (content.length > 0) return { ...node, content };
    // A container must keep content; an empty line stands in
    const filler: WikiNode = isList(node) ? { type: 'listItem', content: [{ type: 'paragraph' }] } : { type: 'paragraph' };
    return { ...node, content: [filler] };
  };

  const blocks = (nodes: readonly WikiNode[], path: number[]): WikiNode[] => {
    const out: WikiNode[] = [];
    const placed: WikiFragment[] = [];
    let index = 0;
    while (index < nodes.length) {
      const secret = fullSecret(nodes[index]);
      if (!secret) {
        out.push(descend(nodes[index], [...path, out.length]));
        index++;
        continue;
      }
      const group: WikiNode[] = [];
      while (index < nodes.length && fullSecret(nodes[index])?.fid === secret.fid) {
        group.push(stripSecret(nodes[index]));
        index++;
      }
      const id = takeId(secret.fid);
      const offset = out.length;
      const fragment: WikiFragment = {
        id,
        audience: secret.audience,
        veil: secret.veil,
        ...(secret.veil === 'veiled' && secret.hint ? { hint: secret.hint } : {}),
        part: 'block',
        seq: seq++,
        anchor: { path, offset, before: offset > 0 ? nodeText(out[offset - 1]).slice(-CONTEXT) : '', after: '' },
        content: group,
      };
      fragments.push(fragment);
      placed.push(fragment);
      if (secret.veil === 'veiled') out.push({ type: 'veilBlock', attrs: { id, size: veilSize(group.map(nodeText).join(' ').length), ...(secret.hint ? { hint: secret.hint } : {}) } });
    }
    for (const fragment of placed) {
      const next = out[fragment.anchor.offset + (fragment.veil === 'veiled' ? 1 : 0)];
      fragment.anchor.after = next ? nodeText(next).slice(0, CONTEXT) : '';
    }
    return out;
  };

  const content = blocks(doc.content, []);
  return { main: { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] }, fragments };
}

// ---------------------------------------------------------------------------
// Merging (reading and editing)
// ---------------------------------------------------------------------------

interface Op {
  part: 'inline' | 'block';
  path: number[];
  offset: number;
  /** Units (inline) or nodes (block) the op replaces: 1 for a placeholder */
  remove: number;
  seq: number;
  content: WikiNode[];
}

function nodeAt(doc: WikiDoc, path: readonly number[]): WikiNode | WikiDoc | null {
  let current: WikiNode | WikiDoc = doc;
  for (const index of path) {
    const next: WikiNode | undefined = current.content?.[index];
    if (!next) return null;
    current = next;
  }
  return current;
}

/** Every text block with its path, in document order */
function textblocks(doc: WikiDoc): { path: number[]; node: WikiNode }[] {
  const result: { path: number[]; node: WikiNode }[] = [];
  const visit = (nodes: readonly WikiNode[] | undefined, path: number[]) => {
    (nodes ?? []).forEach((node, index) => {
      if (isTextblock(node)) result.push({ path: [...path, index], node });
      else visit(node.content, [...path, index]);
    });
  };
  visit(doc.content, []);
  return result;
}

/** Every block container (doc, quotes, lists, list items, table cells) with its path */
function containers(doc: WikiDoc): { path: number[]; node: WikiNode | WikiDoc }[] {
  const result: { path: number[]; node: WikiNode | WikiDoc }[] = [{ path: [], node: doc }];
  const visit = (nodes: readonly WikiNode[] | undefined, path: number[]) => {
    (nodes ?? []).forEach((node, index) => {
      if (isTextblock(node) || !node.content) return;
      if (!isTableFrame(node.type)) result.push({ path: [...path, index], node });
      visit(node.content, [...path, index]);
    });
  };
  visit(doc.content, []);
  return result;
}

const sideMatches = (actual: string, expected: string, end: boolean): boolean | null => (expected === '' ? null : end ? actual.endsWith(expected) : actual.startsWith(expected));

/** At least one side of the context still fits (or there is no context at all) */
function contextFits(before: string, after: string, anchor: WikiAnchor): boolean {
  const checks = [sideMatches(before, anchor.before, true), sideMatches(after, anchor.after, false)];
  return checks.some((check) => check === true) || checks.every((check) => check === null);
}

function findInline(doc: WikiDoc, anchor: WikiAnchor): { path: number[]; offset: number } | null {
  const node = nodeAt(doc, anchor.path);
  if (node && node.type !== 'doc' && isTextblock(node)) {
    const units = unitsOf(node.content);
    if (anchor.offset <= units.length && contextFits(units.slice(0, anchor.offset), units.slice(anchor.offset), anchor)) return { path: anchor.path, offset: anchor.offset };
  }
  const probes: [string, number][] = [];
  if (anchor.before && anchor.after) probes.push([anchor.before + anchor.after, anchor.before.length]);
  if (anchor.before) probes.push([anchor.before, anchor.before.length]);
  if (anchor.after) probes.push([anchor.after, 0]);
  const blocks = textblocks(doc);
  for (const [needle, shift] of probes) {
    for (const block of blocks) {
      const index = unitsOf(block.node.content).indexOf(needle);
      if (index >= 0) return { path: block.path, offset: index + shift };
    }
  }
  return null;
}

function findBlock(doc: WikiDoc, anchor: WikiAnchor): { path: number[]; offset: number } | null {
  const fits = (node: WikiNode | WikiDoc, offset: number) => {
    const children = node.content ?? [];
    if (offset > children.length) return false;
    const before = offset > 0 ? nodeText(children[offset - 1]) : '';
    const after = offset < children.length ? nodeText(children[offset]) : '';
    return contextFits(before, after, anchor);
  };
  const node = nodeAt(doc, anchor.path);
  if (node && (node.type === 'doc' || (!isTextblock(node) && !isTableFrame(node.type) && node.content)) && fits(node, anchor.offset)) return { path: anchor.path, offset: anchor.offset };
  if (!anchor.before && !anchor.after) return null;
  for (const container of containers(doc)) {
    const children = container.node.content ?? [];
    for (let offset = 0; offset <= children.length; offset++) {
      const before = offset > 0 ? nodeText(children[offset - 1]) : '';
      const after = offset < children.length ? nodeText(children[offset]) : '';
      const checks = [sideMatches(before, anchor.before, true), sideMatches(after, anchor.after, false)];
      if (checks.every((check) => check !== false) && checks.some((check) => check === true)) return { path: container.path, offset };
    }
  }
  return null;
}

/** Placeholder of a fragment: its text block or container and offset */
function findPlaceholder(doc: WikiDoc, id: string, part: 'inline' | 'block'): { path: number[]; offset: number } | null {
  if (part === 'inline') {
    for (const block of textblocks(doc)) {
      let units = 0;
      for (const node of block.node.content ?? []) {
        if (node.type === 'veil' && node.attrs?.id === id) return { path: block.path, offset: units };
        units += unitOf(node).length;
      }
    }
    return null;
  }
  for (const container of containers(doc)) {
    const index = (container.node.content ?? []).findIndex((node) => node.type === 'veilBlock' && node.attrs?.id === id);
    if (index >= 0) return { path: container.path, offset: index };
  }
  return null;
}

/** Blocks shaped for their container: list items in lists, other blocks elsewhere */
function fitBlocks(nodes: readonly WikiNode[], container: WikiNode | WikiDoc): WikiNode[] {
  if (isList(container as WikiNode)) return nodes.map((node) => (node.type === 'listItem' ? node : { type: 'listItem', content: [isTextblock(node) || node.content ? node : { type: 'paragraph' }] }));
  const result: WikiNode[] = [];
  for (const node of nodes) {
    if (node.type !== 'listItem') result.push(node);
    else if (result.length > 0 && result[result.length - 1].type === 'bulletList') result[result.length - 1].content!.push(node);
    else result.push({ type: 'bulletList', content: [node] });
  }
  return result;
}

/** Splits inline nodes at a character offset */
function splitInline(nodes: readonly WikiNode[], offset: number): [WikiNode[], WikiNode[]] {
  const left: WikiNode[] = [];
  const right: WikiNode[] = [];
  let units = 0;
  for (const node of nodes) {
    const length = unitOf(node).length;
    if (units + length <= offset) left.push(node);
    else if (units >= offset) right.push(node);
    else {
      const cut = offset - units;
      left.push({ ...node, text: node.text!.slice(0, cut) });
      right.push({ ...node, text: node.text!.slice(cut) });
    }
    units += length;
  }
  return [left, right];
}

/** Drops the first `count` units (placeholders) of inline nodes */
function dropUnits(nodes: WikiNode[], count: number): WikiNode[] {
  let left = count;
  const result: WikiNode[] = [];
  for (const node of nodes) {
    if (left <= 0) {
      result.push(node);
      continue;
    }
    const length = unitOf(node).length;
    if (length <= left) left -= length;
    else {
      result.push({ ...node, text: node.text!.slice(left) });
      left = 0;
    }
  }
  return result;
}

const compareKeys = (a: readonly number[], b: readonly number[]) => {
  for (let index = 0; index < Math.min(a.length, b.length); index++) if (a[index] !== b[index]) return a[index] - b[index];
  return a.length - b.length;
};

export interface MergedWikiDoc {
  doc: WikiDoc;
  /** Fragments whose place could not be found; they were added at the end */
  moved: string[];
}

/**
 * Puts the fragments the reader can open back into the stored text. Merged
 * passages carry the `secret` mark, so views can show them and the editor
 * can save them again. Placeholders of fragments the reader can't open stay.
 */
export function mergeWikiDoc(main: WikiDoc, fragments: readonly WikiFragment[]): MergedWikiDoc {
  const doc: WikiDoc = structuredClone(main);
  const ops: Op[] = [];
  const moved: string[] = [];
  const tail: WikiNode[][] = [];
  for (const fragment of [...fragments].sort((a, b) => a.seq - b.seq)) {
    if (fragment.part !== 'inline' && fragment.part !== 'block') continue;
    const secret: Secret = { fid: fragment.id, audience: fragment.audience, veil: fragment.veil, ...(fragment.hint ? { hint: fragment.hint } : {}) };
    const content = fragment.content.map((node) => addSecret(node, secret));
    const placeholder = fragment.veil === 'veiled' ? findPlaceholder(doc, fragment.id, fragment.part) : null;
    const place = placeholder ?? (fragment.part === 'inline' ? findInline(doc, fragment.anchor) : findBlock(doc, fragment.anchor));
    if (!place) {
      moved.push(fragment.id);
      tail.push(fragment.part === 'inline' ? [{ type: 'paragraph', content }] : content);
      continue;
    }
    ops.push({ part: fragment.part, path: place.path, offset: place.offset, remove: placeholder ? 1 : 0, seq: fragment.seq, content });
  }
  // Back to front, so earlier places stay valid; at one place the lower seq ends up first
  ops.sort((a, b) => compareKeys([...b.path, b.offset], [...a.path, a.offset]) || b.seq - a.seq);
  for (const op of ops) {
    const target = nodeAt(doc, op.path);
    if (!target) continue;
    if (op.part === 'inline') {
      const [left, right] = splitInline(target.content ?? [], op.offset);
      target.content = [...left, ...op.content, ...dropUnits(right, op.remove)];
    } else {
      target.content ??= [];
      target.content.splice(op.offset, op.remove, ...fitBlocks(op.content, target));
    }
  }
  for (const blocks of tail) doc.content.push(...fitBlocks(blocks, doc));
  return { doc, moved };
}

// ---------------------------------------------------------------------------
// Parsing fragment payloads
// ---------------------------------------------------------------------------

const isCount = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;
const FRAGMENT_KEYS = ['v', 'entryId', 'audience', 'veil', 'hint', 'part', 'seq', 'anchor', 'content', 'relations', 'image'];
const PARTS: readonly string[] = ['inline', 'block', 'links', 'image'];

function parseAnchor(value: unknown): WikiAnchor | null {
  if (!isObject(value) || !Object.keys(value).every((key) => ['path', 'offset', 'before', 'after'].includes(key))) return null;
  const { path, offset, before, after } = value;
  if (!Array.isArray(path) || path.length > 24 || !path.every((index) => isCount(index, 100_000))) return null;
  if (!isCount(offset, 1_000_000) || typeof before !== 'string' || typeof after !== 'string' || before.length > CONTEXT * 2 || after.length > CONTEXT * 2) return null;
  return { path: path as number[], offset, before, after };
}

/** Fragment content checked with the document parser (no secret marks inside) */
function parseContent(value: unknown, part: 'inline' | 'block'): WikiNode[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (part === 'inline') return parseWikiDoc({ type: 'doc', content: [{ type: 'paragraph', content: value }] })?.content[0].content ?? null;
  const listItems = value.every((node) => isObject(node) && node.type === 'listItem');
  if (listItems) return parseWikiDoc({ type: 'doc', content: [{ type: 'bulletList', content: value }] })?.content[0].content ?? null;
  return parseWikiDoc({ type: 'doc', content: value })?.content ?? null;
}

export function parseWikiFragment(value: unknown): WikiFragmentPayload | null {
  if (!isObject(value) || value.v !== 1 || !Object.keys(value).every((key) => FRAGMENT_KEYS.includes(key))) return null;
  if (typeof value.entryId !== 'string' || !UUID.test(value.entryId) || !isAudienceKey(value.audience)) return null;
  if (!WIKI_VEILS.includes(value.veil as WikiVeil) || !PARTS.includes(value.part as string) || !isCount(value.seq, 100_000)) return null;
  const part = value.part as WikiFragmentPayload['part'];
  const anchor = parseAnchor(value.anchor);
  if (!anchor) return null;
  if (value.hint !== undefined && (value.veil !== 'veiled' || cleanVeilHint(value.hint) !== value.hint)) return null;
  const hint = value.hint as string | undefined;
  const base = { v: 1 as const, entryId: value.entryId.toLowerCase(), audience: value.audience, veil: value.veil as WikiVeil, ...(hint ? { hint } : {}), part, seq: value.seq, anchor };
  if (part === 'links') {
    const relations = parseRelations(value.relations);
    if (!relations || value.image !== undefined || !Array.isArray(value.content) || value.content.length > 0 || value.veil !== 'hidden') return null;
    return { ...base, content: [], relations };
  }
  if (part === 'image') {
    const image = parseWikiImage(value.image);
    if (!image || value.relations !== undefined || !Array.isArray(value.content) || value.content.length > 0) return null;
    return { ...base, content: [], image };
  }
  if (value.relations !== undefined || value.image !== undefined) return null;
  const content = parseContent(value.content, part);
  if (!content) return null;
  return { ...base, content };
}

export const fragmentPayload = (entryId: string, fragment: WikiFragment): WikiFragmentPayload => ({
  v: 1,
  entryId,
  audience: fragment.audience,
  veil: fragment.veil,
  ...(fragment.hint ? { hint: fragment.hint } : {}),
  part: fragment.part,
  seq: fragment.seq,
  anchor: fragment.anchor,
  content: fragment.content,
  ...(fragment.relations ? { relations: fragment.relations } : {}),
  ...(fragment.image ? { image: fragment.image } : {}),
});

// ---------------------------------------------------------------------------
// Relations and gallery
// ---------------------------------------------------------------------------

export interface SplitWikiExtras {
  /** Relations everyone who reads the entry knows of */
  relations: WikiRelation[];
  /** Gallery without secret images, with veils where the DM chose them */
  gallery: WikiGallerySlot[];
  fragments: WikiFragment[];
}

/**
 * Cuts secret relations (one fragment per audience, reusing the id of the
 * stored fragment for that audience) and secret images (one fragment each)
 * out of an edited payload.
 */
export function splitWikiExtras(
  payload: Pick<WikiPayload, 'links' | 'gallery'>,
  stored: readonly Pick<WikiFragment, 'id' | 'audience' | 'part'>[],
  newId: () => string,
  reserved: ReadonlySet<string> = new Set(),
): SplitWikiExtras {
  const fragments: WikiFragment[] = [];
  const relations: WikiRelation[] = [];
  const secret = new Map<string, WikiRelation[]>();
  for (const relation of payload.links.relations ?? []) {
    const { audience, ...plain } = relation;
    if (!audience) relations.push(plain);
    else secret.set(audience, [...(secret.get(audience) ?? []), plain]);
  }
  for (const [audience, list] of secret) {
    const id = stored.find((fragment) => fragment.part === 'links' && fragment.audience === audience)?.id ?? newId();
    fragments.push({ id, audience, veil: 'hidden', part: 'links', seq: 0, anchor: NO_ANCHOR, content: [], relations: list });
  }

  const gallery: WikiGallerySlot[] = [];
  const used = new Set<string>();
  (payload.gallery ?? []).forEach((slot, index) => {
    if (slot.kind === 'veil' || !slot.secret) {
      gallery.push(slot.kind === 'veil' ? slot : { kind: 'image', image: slot.image });
      return;
    }
    const id = used.has(slot.secret.fid) || reserved.has(slot.secret.fid) ? newId() : slot.secret.fid;
    used.add(id);
    fragments.push({
      id,
      audience: slot.secret.audience,
      veil: slot.secret.veil,
      ...(slot.secret.veil === 'veiled' && slot.secret.hint ? { hint: slot.secret.hint } : {}),
      part: 'image',
      seq: index,
      anchor: { ...NO_ANCHOR, offset: gallery.length },
      content: [],
      image: slot.image,
    });
    if (slot.secret.veil === 'veiled') gallery.push({ kind: 'veil', id, ...(slot.secret.hint ? { hint: slot.secret.hint } : {}) });
  });
  return { relations, gallery, fragments };
}

/** Puts the secret relations and images the reader can open back into the payload */
export function mergeWikiExtras(payload: Pick<WikiPayload, 'links' | 'gallery'>, fragments: readonly WikiFragment[]): Pick<WikiPayload, 'links' | 'gallery'> {
  const relations = [...(payload.links.relations ?? [])];
  for (const fragment of fragments) {
    if (fragment.part === 'links') relations.push(...(fragment.relations ?? []).map((relation) => ({ ...relation, audience: fragment.audience })));
  }
  const gallery: WikiGallerySlot[] = [...(payload.gallery ?? [])];
  const inserts: { offset: number; seq: number; slot: WikiGallerySlot }[] = [];
  for (const fragment of fragments) {
    if (fragment.part !== 'image' || !fragment.image) continue;
    const slot: WikiGallerySlot = { kind: 'image', image: fragment.image, secret: { fid: fragment.id, audience: fragment.audience, veil: fragment.veil, ...(fragment.hint ? { hint: fragment.hint } : {}) } };
    const veil = gallery.findIndex((candidate) => candidate.kind === 'veil' && candidate.id === fragment.id);
    if (veil >= 0) gallery[veil] = slot;
    else inserts.push({ offset: fragment.anchor.offset, seq: fragment.seq, slot });
  }
  // Back to front, so earlier places stay valid
  inserts.sort((a, b) => b.offset - a.offset || b.seq - a.seq);
  for (const insert of inserts) gallery.splice(Math.min(insert.offset, gallery.length), 0, insert.slot);
  const links = { ...payload.links };
  if (relations.length > 0) links.relations = relations;
  else delete links.relations;
  return { links, ...(gallery.length > 0 ? { gallery } : {}) };
}
