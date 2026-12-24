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
/** `INVENTORY_LIMITS.name`; spelled out, so pages that only read content don't load the ledger (a test compares them) */
export const TEXT_LINE_NAME_MAX = 120;
export const EMPTY_TEXT_NOTES: TextItemNotes = { v: 1, prepared: [], left: [] };

const MARK = /^[0-9a-f]{14}$/;
const parseLine = (value: Record<string, unknown>): TextLine | null => {
  const { name, mark } = value;
  if (!isText(name, TEXT_LINE_NAME_MAX) || (mark !== undefined && (typeof mark !== 'string' || !MARK.test(mark)))) return null;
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
