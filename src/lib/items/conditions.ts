/**
 * Item conditions (phase L, plan 20261212_plan_alpha_launch section 13): a
 * clearly marked house rule, the SRD knows no wear. A campaign switches
 * conditions off, uses the standard stages or its own (2 to 10). Each stage
 * lowers the value, the Armor Class contribution of armor and shields and,
 * with the weapon penalty on, the damage of weapons; a stage may make an
 * item unusable.
 *
 * The settings are campaign content of kind 'item_conditions' (one per
 * campaign, visibility 'party', DM roles write), so own stage names stay
 * encrypted. Inventory entries store the stage id, never its name.
 *
 * Quality stages (plan 20261217_plan_item_quality_and_shop_services.md, Q1):
 * stages above the default stage may add a small damage bonus to weapons and
 * an Armor Class bonus to armor and Shields, by the item's rarity. The
 * standard mode has three of them, which DM roles change (`quality`).
 */
import { ITEM_RARITIES } from '../srd/schema';
import { isObject } from '../validate';

export const CONDITION_VERSION = 1;
export const CONDITION_MODES = ['off', 'standard', 'custom'] as const;
export type ConditionMode = (typeof CONDITION_MODES)[number];
export const WEAR_MODES = ['manual', 'automatic'] as const;
export type WearMode = (typeof WEAR_MODES)[number];
export const CONDITION_LIMITS = { stages: { min: 2, max: 10 }, name: 60, quality: 5, value: 500 } as const;

/** Rarity tiers of the stage bonuses: items without magic, then the SRD rarities */
export const ITEM_TIERS = ['mundane', ...ITEM_RARITIES] as const;
export type ItemTier = (typeof ITEM_TIERS)[number];
/** A bonus by rarity tier; missing tiers add nothing */
export type TierBonus = Partial<Record<ItemTier, number>>;

/** Stage ids: lowercase letters, digits and dashes */
export const STAGE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export interface ConditionStage {
  id: string;
  /** Own name; standard stages have none (their name comes from the dictionary) */
  name?: string;
  /** Share of the base value in percent (0 to 500; quality stages above 100) */
  value: number;
  /** Loss of the Armor Class contribution in percent (0 to 100) */
  armor: number;
  /** Loss of weapon damage in percent (0 to 100), when the weapon penalty is on */
  weapon: number;
  /** The item can't be used (a broken weapon, armor without any protection) */
  unusable: boolean;
  /** Quality bonus by rarity: weapon damage and Armor Class of armor and Shields; absent: none */
  bonus?: { damage?: TierBonus; armor?: TierBonus };
}

/** Most a stage adds to damage or Armor Class: a small bonus, below magic items */
export const STAGE_BONUS_MAX = 3;

export interface ConditionSettings {
  v: 1;
  mode: ConditionMode;
  /** Own stages, best first; only used with mode 'custom' */
  stages: ConditionStage[];
  /** Quality stages of the standard mode, best first; absent: `STANDARD_QUALITY` */
  quality?: ConditionStage[];
  weaponPenalty: boolean;
  wear: WearMode;
  /** Repair rules (phase L3); absent means the defaults of `repairRules` */
  repair?: RepairRules;
}

export const REPAIR_RESTS = ['short', 'long', 'free'] as const;
export type RepairRest = (typeof REPAIR_RESTS)[number];

export interface RepairRules {
  /** Repair with the tool that fits the material (ability check) */
  tools: boolean;
  /** Repair with Mending (one stage, up to the stage below the default) */
  spells: boolean;
  /** One attempt per item and method until this rest */
  rest: RepairRest;
  /** Material cost per stage in percent of the base price */
  costPercent: number;
  /** Material rule: tool repairs use repair materials (items) instead of coins */
  materials?: boolean;
}

export const DEFAULT_REPAIR: RepairRules = { tools: true, spells: true, rest: 'short', costPercent: 10 };
export const repairRules = (settings: ConditionSettings | null | undefined): RepairRules => settings?.repair ?? DEFAULT_REPAIR;

function parseRepair(value: unknown): RepairRules | null {
  if (!isObject(value) || !Object.keys(value).every((key) => ['tools', 'spells', 'rest', 'costPercent', 'materials'].includes(key))) return null;
  if (typeof value.tools !== 'boolean' || typeof value.spells !== 'boolean' || !(REPAIR_RESTS as readonly unknown[]).includes(value.rest) || !isPercent(value.costPercent)) return null;
  if (value.materials !== undefined && typeof value.materials !== 'boolean') return null;
  return { tools: value.tools, spells: value.spells, rest: value.rest as RepairRest, costPercent: value.costPercent, ...(value.materials ? { materials: true } : {}) };
}

/** Builds a tier table from values in the order of `ITEM_TIERS`; zeros are left out */
const tiers = (...values: number[]): TierBonus => Object.fromEntries(ITEM_TIERS.flatMap((tier, index) => (values[index] ? [[tier, values[index]]] : [])));

/** Standard quality stages, best first (plan 20261217_plan_item_quality_and_shop_services.md, Q1) */
export const STANDARD_QUALITY: readonly ConditionStage[] = [
  { id: 'flawless', value: 250, armor: 0, weapon: 0, unusable: false, bonus: { damage: tiers(1, 1, 2, 2, 3, 3, 3), armor: tiers(1, 1, 1, 1, 2, 2, 2) } },
  { id: 'masterwork', value: 150, armor: 0, weapon: 0, unusable: false, bonus: { damage: tiers(1, 1, 1, 2, 2, 2, 2), armor: tiers(0, 0, 0, 1, 1, 1, 1) } },
  { id: 'excellent', value: 100, armor: 0, weapon: 0, unusable: false, bonus: { damage: tiers(0, 0, 1, 1, 1, 1, 1) } },
];

/** Standard wear stages from the default stage down (plan section 13, decided 12.12.) */
export const STANDARD_WEAR: readonly ConditionStage[] = [
  { id: 'good', value: 90, armor: 0, weapon: 0, unusable: false },
  { id: 'worn', value: 75, armor: 10, weapon: 10, unusable: false },
  { id: 'badly-worn', value: 50, armor: 25, weapon: 25, unusable: false },
  { id: 'broken', value: 10, armor: 100, weapon: 100, unusable: true },
];

/** Standard stages, best first */
export const STANDARD_STAGES: readonly ConditionStage[] = [...STANDARD_QUALITY, ...STANDARD_WEAR];
export type StandardStageId = 'flawless' | 'masterwork' | 'excellent' | 'good' | 'worn' | 'badly-worn' | 'broken';
export const isStandardStage = (id: string): id is StandardStageId => STANDARD_STAGES.some((stage) => stage.id === id);

export const defaultConditionSettings = (): ConditionSettings => ({ v: CONDITION_VERSION, mode: 'off', stages: STANDARD_STAGES.map((stage) => ({ ...stage })), weaponPenalty: true, wear: 'manual' });

const isPercent = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 100;

/** A tier table: known tiers, whole numbers 0 to `STAGE_BONUS_MAX`; zeros are dropped */
const isItemTier = (value: string): value is ItemTier => ITEM_TIERS.some((tier) => tier === value);
function parseTierBonus(value: unknown): TierBonus | null {
  if (!isObject(value)) return null;
  const table: TierBonus = {};
  for (const [tier, amount] of Object.entries(value)) {
    if (!isItemTier(tier) || typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0 || amount > STAGE_BONUS_MAX) return null;
    if (amount > 0) table[tier] = amount;
  }
  return table;
}

function parseStageBonus(value: unknown): ConditionStage['bonus'] | null {
  if (!isObject(value) || !Object.keys(value).every((key) => key === 'damage' || key === 'armor')) return null;
  const damage = value.damage === undefined ? {} : parseTierBonus(value.damage);
  const armor = value.armor === undefined ? {} : parseTierBonus(value.armor);
  if (!damage || !armor) return null;
  return { ...(Object.keys(damage).length > 0 ? { damage } : {}), ...(Object.keys(armor).length > 0 ? { armor } : {}) };
}

function parseStage(value: unknown): ConditionStage | null {
  if (!isObject(value) || !Object.keys(value).every((key) => ['id', 'name', 'value', 'armor', 'weapon', 'unusable', 'bonus'].includes(key))) return null;
  if (typeof value.id !== 'string' || !STAGE_ID.test(value.id)) return null;
  if (typeof value.value !== 'number' || !Number.isInteger(value.value) || value.value < 0 || value.value > CONDITION_LIMITS.value || !isPercent(value.armor) || !isPercent(value.weapon) || typeof value.unusable !== 'boolean') return null;
  let name: string | undefined;
  if (value.name !== undefined) {
    if (typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > CONDITION_LIMITS.name) return null;
    name = value.name.trim();
  }
  const bonus = value.bonus === undefined ? {} : parseStageBonus(value.bonus);
  if (!bonus) return null;
  return {
    id: value.id,
    ...(name ? { name } : {}),
    value: value.value,
    armor: value.armor,
    weapon: value.weapon,
    unusable: value.unusable,
    ...(Object.keys(bonus).length > 0 ? { bonus } : {}),
  };
}

export function parseConditionSettings(value: unknown): ConditionSettings | null {
  if (!isObject(value) || value.v !== CONDITION_VERSION || !Object.keys(value).every((key) => ['v', 'mode', 'stages', 'quality', 'weaponPenalty', 'wear', 'repair'].includes(key))) return null;
  const repair = value.repair === undefined ? undefined : parseRepair(value.repair);
  if (repair === null) return null;
  if (!(CONDITION_MODES as readonly unknown[]).includes(value.mode) || !(WEAR_MODES as readonly unknown[]).includes(value.wear) || typeof value.weaponPenalty !== 'boolean') return null;
  if (!Array.isArray(value.stages) || value.stages.length < CONDITION_LIMITS.stages.min || value.stages.length > CONDITION_LIMITS.stages.max) return null;
  const stages: ConditionStage[] = [];
  for (const item of value.stages) {
    const stage = parseStage(item);
    if (!stage || stages.some((other) => other.id === stage.id)) return null;
    // Own stages need a name unless they keep a standard id
    if (!stage.name && !isStandardStage(stage.id)) return null;
    stages.push(stage);
  }
  const quality = value.quality === undefined ? undefined : parseQuality(value.quality);
  if (quality === null) return null;
  return { v: CONDITION_VERSION, mode: value.mode as ConditionMode, stages, ...(quality ? { quality } : {}), weaponPenalty: value.weaponPenalty, wear: value.wear as WearMode, ...(repair ? { repair } : {}) };
}

/** Quality stages of the standard mode: 1 to 5, usable, ids apart from the wear stages, named unless standard */
function parseQuality(value: unknown): ConditionStage[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > CONDITION_LIMITS.quality) return null;
  const stages: ConditionStage[] = [];
  for (const item of value) {
    const stage = parseStage(item);
    if (!stage || stage.unusable || stages.some((other) => other.id === stage.id) || STANDARD_WEAR.some((other) => other.id === stage.id)) return null;
    if (!stage.name && !isStandardStage(stage.id)) return null;
    stages.push(stage);
  }
  return stages;
}

/** Stages in force: none when conditions are off */
export function activeStages(settings: ConditionSettings | null | undefined): readonly ConditionStage[] {
  if (!settings || settings.mode === 'off') return [];
  if (settings.mode === 'custom') return settings.stages;
  return settings.quality ? [...settings.quality, ...STANDARD_WEAR] : STANDARD_STAGES;
}

/** Every stage old records may name, also of a mode no longer in force */
export const recordedStages = (settings: ConditionSettings | null | undefined): readonly ConditionStage[] => [...activeStages(settings), ...(settings?.quality ?? []), ...(settings?.stages ?? []), ...STANDARD_STAGES];

/**
 * The stage new entries start in and that entries without a stage count as:
 * "good", or the second stage of own stages (the first when there is one).
 */
export function defaultStage(stages: readonly ConditionStage[]): ConditionStage | null {
  return stages.find((stage) => stage.id === 'good') ?? stages[Math.min(1, stages.length - 1)] ?? null;
}

/** The stage of an entry; unknown or missing ids count as the default stage */
export function stageOf(stages: readonly ConditionStage[], id: string | undefined | null): ConditionStage | null {
  return (id ? stages.find((stage) => stage.id === id) : undefined) ?? defaultStage(stages);
}

/** The next worse stage, or null at the worst */
export function worseStage(stages: readonly ConditionStage[], id: string | undefined): ConditionStage | null {
  const current = stageOf(stages, id);
  const index = current ? stages.indexOf(current) : -1;
  return index >= 0 && index < stages.length - 1 ? stages[index + 1] : null;
}

/** The next better stage, not better than `cap` (a stage id); null when none */
export function betterStage(stages: readonly ConditionStage[], id: string | undefined, cap: string | null = null): ConditionStage | null {
  const current = stageOf(stages, id);
  const index = current ? stages.indexOf(current) : -1;
  const capIndex = cap ? stages.findIndex((stage) => stage.id === cap) : 0;
  return index > 0 && index - 1 >= Math.max(0, capIndex) ? stages[index - 1] : null;
}

/** Display name: own name, or the dictionary's name of a standard stage */
export function stageName(stage: ConditionStage, names: Record<StandardStageId, string>): string {
  return stage.name ?? (isStandardStage(stage.id) ? names[stage.id] : stage.id);
}

/**
 * Armor Class contribution after the stage: the reduced share is cut off
 * (rounded down), an unusable item contributes nothing, a stage bonus adds.
 * Chain mail (16) badly worn: 6 minus 25 % = 4.5, so 4.
 */
export function armorContribution(contribution: number, stage: ConditionStage | null, tier: ItemTier = 'mundane'): number {
  if (!stage || contribution < 0) return contribution;
  if (stage.unusable) return 0;
  return Math.floor((contribution * (100 - stage.armor)) / 100) + stageBonus(stage, 'armor', tier);
}

/** Quality bonus of a stage for an item of this rarity tier; none for unusable stages */
export const stageBonus = (stage: ConditionStage | null, kind: 'damage' | 'armor', tier: ItemTier): number => (stage && !stage.unusable ? (stage.bonus?.[kind]?.[tier] ?? 0) : 0);

/** Rarity tier of an item: its magic rarity, otherwise mundane */
export const itemTier = (item: { data: { magic?: { rarity: (typeof ITEM_RARITIES)[number] } } } | null | undefined): ItemTier => item?.data.magic?.rarity ?? 'mundane';

/** The weapon can't be used at this stage */
export const weaponUnusable = (stage: ConditionStage | null, weaponPenalty: boolean): boolean => Boolean(stage && weaponPenalty && stage.unusable);

/** Value of an item at a stage, in copper (rounded down) */
export const stageValue = (copper: number, stage: ConditionStage | null): number => (stage ? Math.floor((copper * stage.value) / 100) : copper);

/**
 * Stages worth more than the full price are crafted quality (Q1): repair
 * spells and loot rolls stay below them, only a smith's work reaches them.
 */
export const isCraftedStage = (stage: ConditionStage): boolean => stage.value > 100;

/** The stages repairs by spell and rolled loot may reach */
export const ordinaryStages = (stages: readonly ConditionStage[]): readonly ConditionStage[] => stages.filter((stage) => !isCraftedStage(stage));

/**
 * How full the condition ring of an item is (inventory and attack cards):
 * `above` for stages better than the default (a ring in the gold accent
 * around the full one), `full` at the default stage while nothing is used
 * up, `worn` once it wears with the share of the way down to the worst
 * stage left, `unusable` for a stage that can't be used (greyed out, can't
 * be worn or held). With `durability` (uses left in the current stage) the
 * ring shrinks with every use toward the next stage, not only per stage.
 */
export function conditionLevel(
  stages: readonly ConditionStage[],
  id: string | undefined | null,
  durability?: { left: number; total: number } | null,
): { kind: 'above' | 'full' | 'worn' | 'unusable'; fraction: number } | null {
  const current = stageOf(stages, id);
  const base = defaultStage(stages);
  if (!current || !base) return null;
  if (current.unusable) return { kind: 'unusable', fraction: 0 };
  const index = stages.indexOf(current);
  const baseIndex = stages.indexOf(base);
  if (index < baseIndex) return { kind: 'above', fraction: 1 };
  const last = stages.length - 1;
  const share = (at: number) => (last === baseIndex ? 0 : Math.max(0, 1 - (at - baseIndex) / (last - baseIndex)));
  const used = durability && durability.total > 0 ? Math.min(1, Math.max(0, 1 - durability.left / durability.total)) : 0;
  const fraction = Math.round((share(index) - used * (share(index) - share(Math.min(last, index + 1)))) * 100) / 100;
  if (index === baseIndex && used === 0) return { kind: 'full', fraction: 1 };
  return { kind: 'worn', fraction };
}
