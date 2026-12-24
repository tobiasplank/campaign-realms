/**
 * The overview of all text items of a campaign (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 4): who carries which,
 * what became of items of the same name, and what was left as it is. All of
 * it is read from the inventory ledger and the notes of the DM roles.
 */
import { applyInventoryChanges, itemKey, textMark, withDefaultCondition, type HeldItem, type ItemChange } from '../campaign/inventory';
import type { CurrencyBook } from '../campaign/currency';
import { countingChanges, entryHolder, type ChangeDraft, type OpenedEntry } from '../campaign/inventoryStore';
import { exchangeOf, isTextItem, nameKey, undoIdOf, type HeldText, type TextItem } from '../campaign/textReplace';
import type { CharacterSheet } from '../rules/srd521/types';
import { activeStages, defaultStage, type ConditionSettings } from './conditions';
import { isLeft, preparedFor, textHistory, textLineOf, type TextHistory } from './textNoteLines';
import { type TextItemNotes, type TextLine } from './textNotes';

export interface TextExchange {
  holder: string;
  /** Id of the exchange, for taking it back */
  id: string;
  at: string;
  /** The text item as it was held, with its details */
  from: TextItem;
  to: string;
  quantity: number;
  draft: ChangeDraft;
  /** The holder still has what came */
  undoable: boolean;
}

export interface TextRow {
  /** Name and details together (`textLineOf`) */
  key: string;
  line: TextLine;
  /** One of the items, for its name, description and picture */
  item: TextItem;
  /** Everyone who carries exactly this item */
  holdings: HeldText[];
  /** What is secretly behind it */
  prepared: string | null;
  /** What an item of this name became last */
  became: TextExchange | null;
}

export interface TextBoard {
  open: TextRow[];
  left: TextRow[];
  /** Exchanges in force, latest first */
  exchanges: TextExchange[];
  /** Every text item held, for "others carry it too" */
  held: HeldText[];
  /** Items of the campaign that somebody carries, by content or rules reference */
  carried: ReadonlySet<string>;
  history: TextHistory;
}

export interface TextBoardInput {
  entries: readonly OpenedEntry[];
  /** Starting equipment by character id */
  equipment: ReadonlyMap<string, CharacterSheet['equipment']>;
  book: CurrencyBook;
  conditions: ConditionSettings | null;
  notes: TextItemNotes;
}

const NOTHING: CharacterSheet['equipment'] = { items: [], coins: 0 };

/** What a holder has, and the changes that did not count because something was missing */
export function holderState({ entries, equipment, book, conditions }: Omit<TextBoardInput, 'notes'>, holder: string): { items: HeldItem[]; skipped: Set<string> } {
  const skipped = new Set<string>();
  const { items } = applyInventoryChanges(equipment.get(holder) ?? NOTHING, countingChanges(entries, holder, book, conditions), book, defaultStage(activeStages(conditions))?.id ?? null, skipped);
  return { items, skipped };
}

export function textBoard(input: TextBoardInput): TextBoard {
  const { entries, equipment, book, conditions, notes } = input;
  const history = textHistory(entries.map((opened) => opened.change));
  const held: HeldText[] = [];
  const carried = new Set<string>();
  const exchanges: TextExchange[] = [];
  // Descriptions and pictures: an exchange names the item only by its fingerprint
  const written = new Map<string, TextItem>();
  // Details do not depend on the stage, which entries may leave out
  const writtenKey = (item: HeldItem | ItemChange) => itemKey({ ...item, condition: undefined });
  // What is held carries a stage as soon as item conditions are on
  const staged = withDefaultCondition(defaultStage(activeStages(conditions))?.id ?? null);
  for (const { change } of entries) for (const item of change.items) if (isTextItem(item) && !item.mark && !written.has(writtenKey(item))) written.set(writtenKey(item), item);

  for (const holder of new Set([...equipment.keys(), ...entries.map((opened) => entryHolder(opened.entry))])) {
    const { items, skipped } = holderState(input, holder);
    for (const item of items) {
      if (isTextItem(item)) held.push({ holder, item });
      else carried.add(item.ref);
    }
    const counting = new Set(countingChanges(entries, holder, book, conditions).map((change) => change.id));
    for (const { entry, change } of entries) {
      const exchange = entryHolder(entry) === holder && counting.has(change.id) && !skipped.has(change.id) ? exchangeOf(change) : null;
      if (!exchange || !('name' in exchange.from) || !('ref' in exchange.to)) continue;
      const back = undoIdOf(change.id);
      if (counting.has(back) && !skipped.has(back)) continue;
      const { from, to } = exchange;
      const details = written.get(writtenKey(from));
      const { v: _v, ...draft } = change;
      exchanges.push({
        holder,
        id: change.id,
        at: entry.createdAt,
        from: { ...(details ?? { name: from.name }), name: from.name, quantity: -from.quantity, ...(from.condition ? { condition: from.condition } : {}) },
        to: to.ref,
        quantity: to.quantity,
        draft,
        undoable: Boolean(details || !from.mark) && items.some((item) => 'ref' in item && itemKey(item) === itemKey(staged(to)) && item.quantity >= to.quantity),
      });
    }
  }
  exchanges.sort((a, b) => b.at.localeCompare(a.at));

  const rows = (list: readonly HeldText[]): TextRow[] => {
    const byLine = new Map<string, TextRow>();
    for (const entry of list) {
      const line = textLineOf(entry.item);
      const key = `${line.name}#${line.mark ?? ''}`;
      const row = byLine.get(key);
      if (row) row.holdings.push(entry);
      else
        byLine.set(key, {
          key,
          line,
          item: entry.item,
          holdings: [entry],
          prepared: preparedFor(notes, line, history),
          became: exchanges.find((exchange) => nameKey(exchange.from.name) === line.name) ?? null,
        });
    }
    return [...byLine.values()].sort((a, b) => a.item.name.localeCompare(b.item.name) || a.key.localeCompare(b.key));
  };
  const isLeftAt = ({ holder, item }: HeldText) => isLeft(notes, holder, textLineOf(item), history);
  return { open: rows(held.filter((entry) => !isLeftAt(entry))), left: rows(held.filter(isLeftAt)), exchanges, held, carried, history };
}

/** What items of this name became earlier, latest first, each once */
export const earlierRefs = (board: Pick<TextBoard, 'exchanges'>, name: string): string[] => [
  ...new Set(board.exchanges.filter((exchange) => nameKey(exchange.from.name) === nameKey(name)).map((exchange) => exchange.to)),
];

/** The same text item of the same holder */
export const sameHeld = (a: HeldText, b: HeldText): boolean => a.holder === b.holder && nameKey(a.item.name) === nameKey(b.item.name) && textMark(a.item) === textMark(b.item);
