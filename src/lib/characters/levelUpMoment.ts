/**
 * The celebration of a new level (feedback of the play session on
 * 2026-12-29): what the reached level brings, in short, and which level this
 * device has already celebrated for a character. The device keeps only the
 * character's id and a number.
 */
import { levelUpChanges, addClassLevel } from '../rules/srd521/advancement';
import type { RulesContent } from '../rules/srd521/content';
import { multiclassesOf } from '../rules/srd521/multiclass';
import type { LocalizedText } from '../srd/content';
import type { CharacterBuild, DerivedFeature } from '../rules/srd521/types';

/** The page's own signal: somebody pressed a level up button */
export const LEVEL_UP_EVENT = 'realm:level-up';

export interface LevelUpNews {
  features: DerivedFeature[];
  /** Dice that grow with the level, such as Sneak Attack */
  dice: { name: LocalizedText; dice: string }[];
  /** The new Proficiency Bonus, null when it stays */
  proficiency: number | null;
}

/**
 * What the levels up to `level` bring. Without a further class they go to
 * the only class; with several nobody knows yet which one grows, so only
 * what depends on the character's level counts.
 */
export function levelUpNews(build: CharacterBuild, level: number, content: RulesContent): LevelUpNews {
  let after = build;
  while (build.class && after.level < level) {
    const next = addClassLevel(after, build.class);
    if (!next) break;
    after = next;
  }
  const { features, values } = levelUpChanges(content, build, after);
  const bonus = values.find((value) => value.kind === 'proficiency-bonus');
  const proficiency = bonus?.kind === 'proficiency-bonus' ? bonus.after : null;
  if (multiclassesOf(build).length > 0) return { features: [], dice: [], proficiency };
  const counters = (build.class && content.get('class', build.class)?.data.counters) || [];
  const dice = values.flatMap((value) => {
    if (value.kind !== 'counter' || value.before === null || typeof value.after !== 'string' || !/^\d*d\d+$/.test(value.after)) return [];
    const name = counters.find((counter) => counter.key === value.key)?.name;
    return name ? [{ name, dice: value.after }] : [];
  });
  return { features, dice, proficiency };
}

const seenKey = (characterId: string) => `realm.level-up-seen:${characterId}`;

/** Whether this device still owes the character its celebration of `level` */
export function levelUpUnseen(characterId: string, level: number): boolean {
  try {
    return Number(window.localStorage.getItem(seenKey(characterId)) ?? 0) < level;
  } catch {
    // Nothing can be remembered: better no celebration than one at every visit
    return false;
  }
}

export function markLevelUpSeen(characterId: string, level: number): void {
  try {
    window.localStorage.setItem(seenKey(characterId), String(level));
  } catch {
    // Storage blocked: `levelUpUnseen` says no then as well
  }
}
