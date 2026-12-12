/**
 * Wear and repair of carried items (phase L2, L3, plan section 13): which
 * repairs a line offers and the inventory lines a stage change writes. Pure
 * functions; the sheet hook `useItemCare` stores the results.
 */
import type { Ability } from '../srd/schema';
import type { ItemData } from '../srd/schema';
import type { CharacterSheet } from '../rules/srd521/types';
import { REPAIR_TOOLS, materialOf, repairCost, repairDc } from '../rules/srd521/repair';
import type { ItemChange } from '../campaign/inventory';
import { betterStage, defaultStage, stageOf, type ConditionStage, type RepairRules } from './conditions';

/** The SRD spell that mends items (Mending cantrip) */
export const MENDING = 'srd:spell:mending';

/** Moves `quantity` items of one line from one stage to another */
export const stageShift = (ref: string, from: string, to: string, quantity = 1): ItemChange[] => [
  { ref, quantity: -quantity, condition: from },
  { ref, quantity, condition: to },
];

export interface RepairOption {
  method: 'tool' | 'spell';
  /** The stage a success leads to */
  target: ConditionStage;
  /** Tool reference and check (method 'tool') */
  tool?: string;
  ability?: Ability;
  bonus?: number;
  dc?: number;
  /** Material cost in copper (method 'tool') */
  cost: number;
  /** Already tried since the rest that frees the line */
  tried: boolean;
}

export interface RepairInput {
  ref: string;
  data: ItemData;
  condition: string;
  stages: readonly ConditionStage[];
  rules: RepairRules;
  sheet: CharacterSheet;
  /** Ability of a tool from the rules content, by tool reference */
  toolAbility: (toolRef: string) => Ability | null;
  /** Keys of attempts since the last rest (`<method>:<line key>`) */
  tried: (key: string) => boolean;
  lineKey: string;
}

/** Whether the sheet can cast Mending (class cantrips or a feat or species) */
export function knowsMending(sheet: CharacterSheet): boolean {
  const classes = sheet.spellcastingClasses.some((info) => info.knownCantrips.includes(MENDING) || info.featureCantrips.includes(MENDING));
  return classes || sheet.spellGroups.some((group) => group.cantrips.includes(MENDING));
}

/** Repairs a carried line offers; empty when it is in the best reachable stage */
export function repairOptions(input: RepairInput): RepairOption[] {
  const { stages, rules, sheet, condition } = input;
  const current = stageOf(stages, condition);
  const fallback = defaultStage(stages);
  if (!current || !fallback) return [];
  const index = stages.indexOf(current);
  const defaultIndex = stages.indexOf(fallback);
  const options: RepairOption[] = [];
  if (rules.tools) {
    // Tools in the field reach the default stage ("good") at best
    const target = betterStage(stages, current.id, fallback.id);
    const material = materialOf(input.ref, input.data);
    const tool = material ? `srd:item:${REPAIR_TOOLS[material]}` : null;
    const carried = tool !== null && (sheet.carried ?? sheet.equipment.items).some((entry) => entry.item === tool);
    const ability = tool ? input.toolAbility(tool) : null;
    if (target && tool && carried && ability) {
      const proficient = sheet.proficiencies.tools.includes(tool);
      options.push({
        method: 'tool',
        target,
        tool,
        ability,
        bonus: sheet.abilities[ability].modifier + (proficient ? sheet.proficiencyBonus : 0),
        dc: repairDc(index, defaultIndex, current.unusable, index === stages.length - 1),
        cost: repairCost(input.data.cost, rules.costPercent),
        tried: input.tried(`tool:${input.lineKey}`),
      });
    }
  }
  if (rules.spells && knowsMending(sheet)) {
    // Mending reaches the stage right below the default stage at best
    const cap = stages[Math.min(stages.length - 1, defaultIndex + 1)];
    const target = betterStage(stages, current.id, cap.id);
    if (target) options.push({ method: 'spell', target, cost: 0, tried: input.tried(`spell:${input.lineKey}`) });
  }
  return options;
}

/** Result of a tool check: success moves a stage, a failure by 5 or more uses up the material */
export function toolOutcome(total: number, dc: number): { success: boolean; materialLost: boolean } {
  const success = total >= dc;
  return { success, materialLost: success || dc - total >= 5 };
}
