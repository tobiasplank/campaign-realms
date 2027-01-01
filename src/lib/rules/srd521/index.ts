/**
 * Rules engine for SRD 5.2.1 characters. Runs in clients only (characters
 * are end-to-end encrypted): before saving in the owner's client, before
 * approving in the DM's client and when displaying a sheet.
 */
import { BUILD_VERSION, type CharacterBuild } from './types.ts';

export * from './types.ts';
export { createRulesContent, resolveRef, refKey, withCurrentRefs, withHeld, type ContentSource, type RulesContent } from './content.ts';
export {
  STANDARD_ARRAY,
  POINT_BUY_BUDGET,
  POINT_BUY_COST,
  abilityModifier,
  pointBuyCost,
  rolledScore,
  finalAbilityScores,
  resolvedAbilityScores,
} from './abilities.ts';
export { resolveBuild, type ResolvedBuild } from './choices.ts';
export { proficiencyBonus } from './proficiency.ts';
export { averageHitDie } from './hitPoints.ts';
export { deriveCharacterSheet } from './derive.ts';
export { validateCharacterBuild, isComplete, MIN_LEVEL, MAX_LEVEL, type RulesOptions } from './validate.ts';
export {
  XP_THRESHOLDS,
  addClassLevel,
  applyLevelUp,
  appliedSwaps,
  levelUpHitPointsDone,
  earnedLevel,
  levelForXp,
  levelUpAvailable,
  levelUpChanges,
  levelUpClassChoices,
  levelUpSwapRules,
  levelUpSwapSlots,
  withoutSwaps,
  xpForLevel,
  xpProgress,
  type LevelUpChanges,
  type LevelUpHitPoints,
  type LevelUpPlan,
  type LevelUpSwap,
  type LevelUpSwapSlot,
  type LevelUpValue,
} from './advancement.ts';
export { defaultLevelOrder, isLevelOrderConsistent, levelOrderOf } from './levelOrder.ts';
export {
  parseCharacterBuild,
  parseCharacterSheet,
  parseCharacterCard,
  parseCharacterStory,
  STORY_FIELDS,
  type CharacterSheetSection,
  type CharacterCardSection,
  type CharacterStorySection,
  type StoryField,
} from './parse.ts';

/** Starting point of the character wizard */
export function createEmptyBuild(level = 1): CharacterBuild {
  return {
    version: BUILD_VERSION,
    level,
    class: null,
    background: null,
    species: null,
    abilities: null,
    backgroundBonus: {},
    choices: {},
    hitPoints: { method: 'average', rolls: [] },
    alignment: null,
    purchases: [],
  };
}
export { diffBuilds, diffSheets, type SheetChange } from './diff.ts';
export { buildClasses, conformBuild, hasRuleConflicts, rankedScores, type ConformDecisions, type ConformResult, type ConformRules, type Conflict } from './conform.ts';
