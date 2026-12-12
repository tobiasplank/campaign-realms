/**
 * Order of the character levels after the first (`build.levelOrder`): which
 * class gained each level. Multiclass hit points depend on it (rolled hit
 * points belong to the die of the class that gained the level). Builds from
 * the character wizard have no order; their levels count as the first
 * class's levels 2 and up, then each further class in the order taken.
 */
import { initialClassLevel, multiclassesOf } from './multiclass.ts';
import type { CharacterBuild } from './types.ts';

/** The order a build without `levelOrder` stands for */
export function defaultLevelOrder(build: CharacterBuild): string[] {
  if (!build.class) return [];
  const order: string[] = Array.from({ length: Math.max(0, initialClassLevel(build) - 1) }, () => build.class as string);
  for (const entry of multiclassesOf(build)) for (let index = 0; index < entry.level; index++) order.push(entry.class);
  return order;
}

/** True when `levelOrder` names every level after the first with its class, matching the class levels */
export function isLevelOrderConsistent(build: CharacterBuild): boolean {
  const order = build.levelOrder;
  if (!order || !build.class || order.length !== build.level - 1) return false;
  const expected = new Map<string, number>([[build.class, initialClassLevel(build) - 1]]);
  for (const entry of multiclassesOf(build)) expected.set(entry.class, (expected.get(entry.class) ?? 0) + entry.level);
  const counted = new Map<string, number>();
  for (const ref of order) counted.set(ref, (counted.get(ref) ?? 0) + 1);
  return [...expected].every(([ref, count]) => (counted.get(ref) ?? 0) === count) && [...counted.keys()].every((ref) => expected.has(ref));
}

/** The class of every level after the first: `levelOrder` when consistent, else the default order */
export const levelOrderOf = (build: CharacterBuild): string[] => (isLevelOrderConsistent(build) ? [...(build.levelOrder as string[])] : defaultLevelOrder(build));
