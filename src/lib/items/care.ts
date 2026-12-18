/**
 * Wear and repair of carried items (phase L2, L3, plan section 13): which
 * repairs a line offers and the inventory lines a stage change writes. Pure
 * functions; the sheet hook `useItemCare` stores the results.
 */
import type { Ability, ItemData, SpellData, SpellRepair } from '../srd/schema';
import type { CharacterSheet } from '../rules/srd521/types';
import { NICK_DC, REPAIR_TOOLS, materialOf, repairCost, repairDc, toolCheckBonus } from '../rules/srd521/repair';
import type { ItemChange } from '../campaign/inventory';
import { chooseMaterial, gradeFor, type HeldMaterial, type MaterialChoice } from './materials';
import { betterStage, defaultStage, isCraftedStage, stageOf, type ConditionStage, type RepairRules } from './conditions';

/** The SRD spell that mends items (Mending cantrip) */
export const MENDING = 'srd:spell:mending';

/** Mending: one stage, up to the default stage, never broken items */
export const MENDING_POWER: SpellRepair = { stages: 1, aboveDefault: false, broken: false };

/** A spell that repairs, with its power and level */
export interface RepairSpell {
  ref: string;
  level: number;
  power: SpellRepair;
}

/** Repair power of a spell: Mending's, or a campaign spell's own (house rule); null for spells that don't repair */
export function repairPowerOf(ref: string, data: SpellData | null | undefined): SpellRepair | null {
  if (ref === MENDING) return MENDING_POWER;
  return data?.repair ?? null;
}

/** Every spell the sheet knows: class cantrips and spells, feature spells, feat and species spells */
export function knownSpellRefs(sheet: CharacterSheet): string[] {
  const refs = new Set<string>();
  for (const info of sheet.spellcastingClasses) {
    for (const list of [info.knownCantrips, info.featureCantrips, info.preparedList, info.alwaysPrepared, info.featureSpells]) for (const ref of list) refs.add(ref);
  }
  for (const group of sheet.spellGroups) for (const ref of [...group.cantrips, ...group.spells]) refs.add(ref);
  return [...refs];
}

/**
 * Repair spells the sheet casts without spending anything (cantrips), as
 * item cards and the repair drawer offer them; repair spells of higher
 * levels are cast from the spellbook, where the slot is spent.
 */
export function cantripRepairSpells(sheet: CharacterSheet, spellOf: (ref: string) => SpellData | null): RepairSpell[] {
  return knownSpellRefs(sheet).flatMap((ref) => {
    const data = spellOf(ref);
    const power = repairPowerOf(ref, data);
    const level = data?.level ?? 0;
    return power && level === 0 ? [{ ref, level, power }] : [];
  });
}

/** Moves `quantity` items of one line from one stage to another */
export const stageShift = (ref: string, from: string, to: string, quantity = 1): ItemChange[] => [
  { ref, quantity: -quantity, condition: from },
  { ref, quantity, condition: to },
];

export interface RepairOption {
  method: 'tool' | 'spell';
  /** The spell that repairs (method 'spell') */
  spell?: string;
  /** The target lies above the default stage: only a Dungeon Master's decision moves it there */
  aboveDefault?: boolean;
  /** The stage a success leads to */
  target: ConditionStage;
  /** Only small nicks: the stage stays and the uses worn off in it come back (cheaper, easier) */
  touchUp?: boolean;
  /** Material rule: the pieces this repair uses (or what is missing); `cost` is 0 then */
  material?: MaterialChoice;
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
  /** Uses worn off in the current stage and the uses of one stage (automatic wear) */
  wear?: number;
  perStage?: number;
  /** Repair materials the character carries (material rule) */
  materials?: readonly HeldMaterial[];
  /** Repair spells to offer (Mending, campaign spells with a repair power) */
  spells?: readonly RepairSpell[];
}

/** Durability of a line over all its stages, and within the stage it is in */
export interface LineDurability {
  /** Uses left until the item can't be used any more */
  left: number;
  /** All uses from the default stage (one stage more for better stages: 90 for good, 120 for excellent at 30 per stage) */
  total: number;
  stageLeft: number;
  stageTotal: number;
}

/**
 * Durability of a line: every stage from the one it is in (or the default
 * stage, whichever is better) down to the first unusable stage holds
 * `perStage` uses; `wear` uses are worn off in the current stage.
 */
export function lineDurability(stages: readonly ConditionStage[], condition: string | undefined, perStage: number, wear: number): LineDurability | null {
  const current = stageOf(stages, condition);
  const fallback = defaultStage(stages);
  if (!current || !fallback || perStage <= 0) return null;
  const index = stages.indexOf(current);
  const unusable = stages.findIndex((stage) => stage.unusable);
  const end = unusable >= 0 ? unusable : stages.length - 1;
  const top = Math.min(index, stages.indexOf(fallback));
  const total = perStage * Math.max(0, end - top);
  const stageLeft = index >= end ? 0 : Math.max(0, perStage - wear);
  const left = index >= end ? 0 : perStage * (end - index - 1) + stageLeft;
  return { left, total, stageLeft, stageTotal: perStage };
}

/**
 * The stage a repair spell leads to: up by its stages, not above the
 * default stage unless the spell may, and never into crafted quality; null when it can't raise the item
 * (broken items only with a spell that repairs them).
 */
export function spellTarget(stages: readonly ConditionStage[], current: ConditionStage, power: SpellRepair): ConditionStage | null {
  const fallback = defaultStage(stages);
  const index = stages.indexOf(current);
  if (!fallback || index < 0 || (current.unusable && !power.broken)) return null;
  const crafted = stages.findIndex((stage) => !isCraftedStage(stage));
  const cap = power.aboveDefault ? Math.max(0, crafted) : stages.indexOf(fallback);
  const to = Math.max(cap, index - power.stages);
  return to < index ? stages[to] : null;
}

/**
 * Repairs a carried line offers; empty when there is nothing to repair.
 * Tools reach the default stage ("good") at best; small nicks (uses worn
 * off in a stage nothing better can be reached from) cost only their share
 * of the material and an easier check. Mending reaches the default stage
 * too and mends nicks, but never an unusable (broken) item; campaign spells
 * with a repair power (house rule) reach as far as their power allows.
 */
export function repairOptions(input: RepairInput): RepairOption[] {
  const { stages, rules, sheet, condition } = input;
  const current = stageOf(stages, condition);
  const fallback = defaultStage(stages);
  if (!current || !fallback) return [];
  const index = stages.indexOf(current);
  const defaultIndex = stages.indexOf(fallback);
  const target = betterStage(stages, current.id, fallback.id);
  const wear = input.wear ?? 0;
  const perStage = input.perStage ?? 0;
  const nicks = !target && !current.unusable && wear > 0 && perStage > 0;
  const options: RepairOption[] = [];
  if (rules.tools && (target || nicks)) {
    const material = materialOf(input.ref, input.data);
    const tool = material ? `srd:item:${REPAIR_TOOLS[material]}` : null;
    const carried = tool !== null && (sheet.carried ?? sheet.equipment.items).some((entry) => entry.item === tool);
    const ability = tool ? input.toolAbility(tool) : null;
    if (tool && carried && ability) {
      const proficient = sheet.proficiencies.tools.includes(tool);
      const fullCost = repairCost(input.data.cost, rules.costPercent);
      const material = rules.materials ? materialFor(input, current, target ?? current, nicks) : null;
      options.push({
        method: 'tool',
        target: target ?? current,
        ...(nicks ? { touchUp: true } : {}),
        tool,
        ability,
        bonus: toolCheckBonus(sheet.abilities[ability].modifier, proficient, sheet.proficiencyBonus),
        dc: nicks ? NICK_DC : repairDc(index, defaultIndex, current.unusable, index === stages.length - 1),
        cost: material ? 0 : nicks ? Math.ceil((fullCost * Math.min(wear, perStage)) / perStage) : fullCost,
        ...(material ? { material } : {}),
        tried: input.tried(`tool:${input.lineKey}`),
      });
    }
  }
  if (rules.spells) {
    for (const spell of input.spells ?? []) {
      const reached = spellTarget(stages, current, spell.power);
      // Small nicks: nothing better to reach, but uses worn off in the stage
      const spellNicks = !reached && !current.unusable && wear > 0 && perStage > 0;
      if (!reached && !spellNicks) continue;
      options.push({
        method: 'spell',
        spell: spell.ref,
        target: reached ?? current,
        ...(spellNicks ? { touchUp: true } : {}),
        ...(reached && stages.indexOf(reached) < defaultIndex ? { aboveDefault: true } : {}),
        cost: 0,
        tried: input.tried(`spell:${input.lineKey}`),
      });
    }
  }
  return options;
}

/**
 * Material a tool repair uses under the material rule: the uses it brings
 * back (a stage, the nicks worn off in it, or the way up to the target)
 * in whole pieces of the item's material and grade.
 */
function materialFor(input: RepairInput, current: ConditionStage, target: ConditionStage, nicks: boolean): MaterialChoice | null {
  const kind = materialOf(input.ref, input.data);
  if (!kind) return null;
  const perStage = input.perStage ?? 0;
  const wear = input.wear ?? 0;
  let points = 0;
  if (nicks) points = Math.min(wear, perStage);
  else if (perStage > 0) {
    const before = lineDurability(input.stages, current.id, perStage, wear)?.left ?? 0;
    const after = lineDurability(input.stages, target.id, perStage, 0)?.left ?? 0;
    points = after - before;
  }
  return chooseMaterial(input.materials ?? [], kind, gradeFor(input.data), points);
}

/**
 * Why no repair spell offers a repair for a line, so the repair dialog can
 * say so: spells are off in the campaign, the character knows no repair
 * spell, or the item is broken and no spell repairs broken items (Mending
 * fixes nicks and tears). Null otherwise.
 */
export function spellBlocked(input: Pick<RepairInput, 'stages' | 'rules' | 'condition'> & { spells: readonly RepairSpell[] }): { reason: 'off' | 'unknown' | 'broken' } | null {
  const { stages, rules, condition, spells } = input;
  if (!rules.spells) return { reason: 'off' };
  if (spells.length === 0) return { reason: 'unknown' };
  return stageOf(stages, condition)?.unusable && !spells.some((spell) => spell.power.broken) ? { reason: 'broken' } : null;
}

