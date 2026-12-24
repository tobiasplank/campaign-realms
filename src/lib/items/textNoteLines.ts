/**
 * Finding and changing what DM roles noted about a text item (`textNotes.ts`;
 * plan 20261221_plan_next_stage/06_text_items.md, phases 4 and 7): a note
 * belongs to a name with its details and stays with the item when its
 * holder edits it.
 */
import { textMark, type ItemChange } from '../campaign/inventory';
import { nameKey } from '../campaign/textReplace';
import { TEXT_NOTES_MAX, type TextItemNotes, type TextLine } from './textNotes';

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
