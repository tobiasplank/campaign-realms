/**
 * Loot after an encounter (phase L4, plan section 13): the gear of defeated
 * opponents as SRD or campaign items, a random condition per item when item
 * conditions are on, and the Experience Points of their stat blocks.
 *
 * SRD 5.2.1 stat blocks list gear by name ("Leather Armor, Scimitar,
 * Shield"); names are matched against the item names in the reader's
 * language. Natural weapons are not gear and never appear. Encounters
 * (phase E2) send exact items and coins instead: planned loot, the gear of
 * the defeated and the loot generator (src/lib/encounters/lootGenerator.ts).
 */
import { ordinaryStages, type ConditionStage } from './conditions';

export interface LootItem {
  ref: string;
  quantity: number;
  condition?: string;
}

const normalize = (text: string) =>
  text
    .toLocaleLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Items named in a gear line: comma separated names, optionally with a
 * count in brackets ("Javelin (6)"); plurals match the singular name.
 */
export function matchGear(line: string, items: readonly { ref: string; label: string }[]): LootItem[] {
  const byName = new Map(items.map((item) => [normalize(item.label), item.ref]));
  const found = new Map<string, number>();
  for (const part of line.split(/[,;]| and | und /)) {
    const match = /^(.*?)(?:\s*\((\d{1,3})\))?$/.exec(part.trim());
    if (!match) continue;
    const name = normalize(match[1]);
    if (!name) continue;
    const ref = byName.get(name) ?? byName.get(name.replace(/s$/, '')) ?? byName.get(name.replace(/es$/, ''));
    if (!ref) continue;
    found.set(ref, (found.get(ref) ?? 0) + (match[2] ? Number(match[2]) : 1));
  }
  return [...found].map(([ref, quantity]) => ({ ref, quantity }));
}

/**
 * Random stage of loot: rarely like new, mostly worn (weights 1, 3, 4, 3, 1
 * spread over the stages); `worse` (armor of the defeated) moves one stage
 * down when possible.
 */
export function lootCondition(all: readonly ConditionStage[], random: () => number, worse = false): ConditionStage | null {
  // Crafted quality is a smith's work, never rolled
  const stages = ordinaryStages(all);
  if (stages.length === 0) return null;
  const weights = stages.map((_, index) => {
    const position = stages.length === 1 ? 0.5 : index / (stages.length - 1);
    return 1 + 3 * (1 - Math.abs(position - 0.5) * 2);
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = random() * total;
  let index = 0;
  for (; index < weights.length - 1; index++) {
    roll -= weights[index];
    if (roll < 0) break;
  }
  if (worse) index = Math.min(stages.length - 1, index + 1);
  return stages[index];
}

/** Lines of the same item and stage add up */
export function mergeLoot(items: readonly LootItem[]): LootItem[] {
  const lines = new Map<string, LootItem>();
  for (const item of items) {
    const key = `${item.ref}|${item.condition ?? ''}`;
    const current = lines.get(key);
    lines.set(key, { ...item, quantity: (current?.quantity ?? 0) + item.quantity });
  }
  return [...lines.values()];
}
