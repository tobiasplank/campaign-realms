/**
 * What DM roles noted about the text items of a campaign (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 4 and 7): the item that
 * is secretly behind one, and those they left as they are. Campaign content
 * of kind `text_item_notes`, one row per campaign, sealed for DM roles only
 * (the database allows no other visibility). It never reaches a player.
 *
 * What was replaced is not noted here: the inventory ledger says it.
 */
import { isObject, hasOnly, isText, UUID } from '../validate';
import { parseContentRef } from '../srd/content';
import { INVENTORY_LIMITS, textMark, type ItemChange } from '../campaign/inventory';
import { nameKey } from '../campaign/textReplace';

export interface TextLine {
  /** `nameKey` of the text item */
  name: string;
  /** Fingerprint of its description and picture (`textMark`); missing without any */
  mark?: string;
}
export interface PreparedText extends TextLine {
  /** Rules or campaign item behind it */
  ref: string;
}
export interface LeftText extends TextLine {
  /** Ledger key of the holder: character id or `party:<id>` */
  holder: string;
}
export interface TextItemNotes {
  v: 1;
  prepared: PreparedText[];
  left: LeftText[];
}

export const TEXT_NOTES_MAX = 500;
export const EMPTY_TEXT_NOTES: TextItemNotes = { v: 1, prepared: [], left: [] };

const MARK = /^[0-9a-f]{14}$/;
const parseLine = (value: Record<string, unknown>): TextLine | null => {
  const { name, mark } = value;
  if (!isText(name, INVENTORY_LIMITS.name) || (mark !== undefined && (typeof mark !== 'string' || !MARK.test(mark)))) return null;
  return { name, ...(typeof mark === 'string' ? { mark } : {}) };
};

function parsePrepared(value: unknown): PreparedText | null {
  if (!isObject(value) || !hasOnly(value, ['name', 'mark', 'ref'])) return null;
  const line = parseLine(value);
  return line && typeof value.ref === 'string' && parseContentRef(value.ref) ? { ...line, ref: value.ref } : null;
}

function parseLeft(value: unknown): LeftText | null {
  if (!isObject(value) || !hasOnly(value, ['name', 'mark', 'holder'])) return null;
  const line = parseLine(value);
  return line && typeof value.holder === 'string' && UUID.test(value.holder.replace(/^party:/, '')) ? { ...line, holder: value.holder } : null;
}

export function parseTextItemNotes(value: Record<string, unknown>): TextItemNotes | null {
  if (!hasOnly(value, ['v', 'prepared', 'left']) || value.v !== 1) return null;
  if (!Array.isArray(value.prepared) || !Array.isArray(value.left) || value.prepared.length > TEXT_NOTES_MAX || value.left.length > TEXT_NOTES_MAX) return null;
  const prepared = value.prepared.map(parsePrepared);
  const left = value.left.map(parseLeft);
  if (prepared.includes(null) || left.includes(null)) return null;
  return { v: 1, prepared: prepared as PreparedText[], left: left as LeftText[] };
}

export const textLineOf = (item: ItemChange & { name: string }): TextLine => {
  const mark = textMark(item);
  return { name: nameKey(item.name), ...(mark ? { mark } : {}) };
};
const lineId = (line: TextLine) => `${line.name}#${line.mark ?? ''}`;

/**
 * What each text item was called before its holder changed it. A note stays
 * with the item when a player renames it or adds a description.
 */
export type TextHistory = ReadonlyMap<string, ReadonlySet<string>>;

export function textHistory(changes: Iterable<{ kind?: string; items: readonly ItemChange[] }>): TextHistory {
  const before = new Map<string, Set<string>>();
  for (const { kind, items } of changes) {
    if (kind !== 'text' || items.length !== 2) continue;
    const from = items.find((item) => item.quantity < 0);
    const to = items.find((item) => item.quantity > 0);
    if (!from || !to || !('name' in from) || !('name' in to)) continue;
    const key = lineId(textLineOf(to));
    before.set(key, (before.get(key) ?? new Set()).add(lineId(textLineOf(from))));
  }
  return before;
}

/** The item's own line and every line it had before, nearest first */
function family(line: TextLine, history: TextHistory): string[] {
  const all = [lineId(line)];
  for (const key of all) for (const earlier of history.get(key) ?? []) if (!all.includes(earlier)) all.push(earlier);
  return all;
}

const nearest = <T extends TextLine>(notes: readonly T[], line: TextLine, history: TextHistory): T | null => {
  for (const key of family(line, history)) {
    const note = notes.find((entry) => lineId(entry) === key);
    if (note) return note;
  }
  return null;
};

/** The item secretly behind a text item */
export const preparedFor = (notes: TextItemNotes, line: TextLine, history: TextHistory): string | null => nearest(notes.prepared, line, history)?.ref ?? null;

export const isLeft = (notes: TextItemNotes, holder: string, line: TextLine, history: TextHistory): boolean =>
  nearest(notes.left.filter((entry) => entry.holder === holder), line, history) !== null;

/** Sets or (with null) removes what is behind a text item; the latest notes stay when there are too many */
export function withPrepared(notes: TextItemNotes, line: TextLine, ref: string | null, history: TextHistory): TextItemNotes {
  const known = new Set(family(line, history));
  const rest = notes.prepared.filter((entry) => !known.has(lineId(entry)));
  return { ...notes, prepared: [...rest, ...(ref ? [{ ...line, ref }] : [])].slice(-TEXT_NOTES_MAX) };
}

export function withLeft(notes: TextItemNotes, holder: string, line: TextLine, left: boolean, history: TextHistory): TextItemNotes {
  const known = new Set(family(line, history));
  const rest = notes.left.filter((entry) => entry.holder !== holder || !known.has(lineId(entry)));
  return { ...notes, left: [...rest, ...(left ? [{ ...line, holder }] : [])].slice(-TEXT_NOTES_MAX) };
}
