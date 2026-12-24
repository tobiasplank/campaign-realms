/**
 * Pictures of text items nobody needs any more (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 2). The ledger keeps its
 * entries for good, the uploaded files only as long as an item shows them:
 * the member who uploaded a picture deletes it once the item is gone, so
 * its room in the campaign's storage is free again.
 */
import { applyInventoryChanges, textMark, type CountedChange, type InventoryChange, type ItemChange } from './inventory';
import type { OpenedEntry } from './inventoryStore';

/** Own entries can be taken back for 15 minutes; pictures stay a little longer */
const KEEP_MS = 20 * 60 * 1000;

const linesOf = (change: InventoryChange): ItemChange[] => [
  ...change.items,
  ...Object.values(change.transfer ?? {}).flatMap((line) => line.items),
  ...Object.values(change.offers ?? {}).flatMap((line) => line.items),
];

/**
 * Pictures `userId` uploaded for text items of the character that no longer
 * exist, latest first. An item that was ever offered, given away, received or
 * put into a storage keeps its picture: someone else may hold it. The file
 * itself is remembered too, because the text beside it may change afterwards.
 * In doubt a picture stays. `counting` are the
 * changes that count for the character; text items come only from them.
 */
export function spentPictures(entries: readonly OpenedEntry[], counting: readonly CountedChange[], characterId: string, userId: string, now: number): string[] {
  const pictures = new Map<string, { marks: Set<string>; last: number }>();
  const passedOn = new Set<string>();
  const passedFiles = new Set<string>();
  const held = new Set(applyInventoryChanges({ items: [], coins: 0 }, counting).items.map(textMark));
  const touched = new Map<string, number>();
  for (const { entry, change } of entries) {
    const own = entry.characterId === characterId && entry.authorId === userId && entry.status === 'applied' && (change.kind === 'text' || change.kind === 'use');
    for (const item of linesOf(change)) {
      const mark = textMark(item);
      if (!mark || 'ref' in item) continue;
      if (!own) {
        passedOn.add(mark);
        if (item.image) passedFiles.add(item.image.path);
        continue;
      }
      touched.set(mark, Math.max(touched.get(mark) ?? 0, Date.parse(entry.createdAt)));
      if (item.image?.path.startsWith(`${userId}/`)) {
        const picture = pictures.get(item.image.path) ?? { marks: new Set<string>(), last: 0 };
        picture.marks.add(mark);
        pictures.set(item.image.path, picture);
      }
    }
  }
  return [...pictures]
    .flatMap(([path, { marks }]) => {
      const list = [...marks];
      if (passedFiles.has(path) || list.some((mark) => passedOn.has(mark) || held.has(mark))) return [];
      const last = Math.max(...list.map((mark) => touched.get(mark) ?? 0));
      return now - last >= KEEP_MS ? [{ path, last }] : [];
    })
    .sort((a, b) => b.last - a.last)
    .map(({ path }) => path);
}
