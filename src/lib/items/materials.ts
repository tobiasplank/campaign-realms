/**
 * Repair materials (homebrew package of the item condition house rule): the
 * built-in package of materials a campaign can add as its own items, and the
 * material rule that makes tool repairs use them instead of coins. Pure
 * functions; the editor saves the entries as campaign content of kind `item`.
 */
import type { ItemData, MaterialGrade } from '../srd/schema';
import { MATERIAL_GRADES, parseContentData } from '../srd/schema';
import type { LocalizedText } from '../srd/content';
import { REPAIR_MATERIALS, type RepairMaterial } from '../rules/srd521/repair';
import type { EntryPayload } from '../campaignContent/payload';
import { PAYLOAD_VERSION } from '../campaignContent/registry';
import { uuidV7 } from '../crypto/campaignContent';
import { recordOf } from '../validate';

/** Uses of durability one piece mends, by grade */
export const MATERIAL_POINTS: Record<MaterialGrade, number> = { plain: 10, fine: 25, masterwork: 50 };

/** Price of one piece in copper, by material and grade */
const PRICES: Record<RepairMaterial, Record<MaterialGrade, number>> = {
  metal: { plain: 40, fine: 600, masterwork: 6000 },
  leather: { plain: 30, fine: 500, masterwork: 5000 },
  wood: { plain: 20, fine: 400, masterwork: 4000 },
  cloth: { plain: 10, fine: 300, masterwork: 3000 },
  mechanism: { plain: 50, fine: 800, masterwork: 8000 },
};

/** Weight of one piece in pounds */
const WEIGHTS: Record<RepairMaterial, number> = { metal: 2, leather: 1, wood: 2, cloth: 0.5, mechanism: 1 };

export interface MaterialDefinition {
  /** `<material>-<grade>`, the key of its texts */
  key: `${RepairMaterial}-${MaterialGrade}`;
  material: RepairMaterial;
  grade: MaterialGrade;
}

/** Every material in every grade: mends every item that has a repair tool */
export const MATERIAL_PACK: readonly MaterialDefinition[] = REPAIR_MATERIALS.flatMap((material) => MATERIAL_GRADES.map((grade) => ({ key: `${material}-${grade}` as const, material, grade })));

export const gradeRank = (grade: MaterialGrade): number => MATERIAL_GRADES.indexOf(grade);

/** Grade an item needs: plain for mundane and common items, fine for uncommon and rare, masterwork above */
export function gradeFor(data: ItemData): MaterialGrade {
  const rarity = data.magic?.rarity;
  if (!rarity || rarity === 'common') return 'plain';
  return rarity === 'uncommon' || rarity === 'rare' ? 'fine' : 'masterwork';
}

export const materialData = (definition: MaterialDefinition): ItemData =>
  ({
    cost: PRICES[definition.material][definition.grade],
    weight: WEIGHTS[definition.material],
    use: { category: 'gear' },
    repairs: { material: definition.material, grade: definition.grade, points: MATERIAL_POINTS[definition.grade] },
  }) as ItemData;

/** Texts of a material in every language: name and description */
export type MaterialTexts = Record<string, { name: string; description: string }>;

/** The campaign entry of a material (a new lineage) */
export function materialPayload(definition: MaterialDefinition, texts: Record<string, MaterialTexts>): EntryPayload {
  const name: Record<string, string> = {};
  const description: Record<string, string> = {};
  for (const [lang, dictionary] of Object.entries(texts)) {
    const text = dictionary[definition.key];
    if (!text) continue;
    name[lang] = text.name;
    description[lang] = text.description;
  }
  return { v: PAYLOAD_VERSION, lineageId: uuidV7(), name: name as LocalizedText, description: description as LocalizedText, data: recordOf(materialData(definition)) };
}

/** Materials of the package the campaign has no item for yet (any item with the same material and grade counts) */
export function missingMaterials(items: readonly { data: Record<string, unknown> | ItemData }[]): MaterialDefinition[] {
  const present = new Set(
    items.flatMap((item) => {
      const repairs = parseContentData('item', item.data)?.repairs;
      return repairs ? [`${repairs.material}-${repairs.grade}`] : [];
    }),
  );
  return MATERIAL_PACK.filter((definition) => !present.has(definition.key));
}

/** A material the character carries */
export interface HeldMaterial {
  ref: string;
  condition?: string;
  held: number;
  repairs: NonNullable<ItemData['repairs']>;
}

export type MaterialChoice =
  | { ref: string; condition?: string; count: number; grade: MaterialGrade; missing?: undefined }
  /** Not enough material: `count` pieces of `grade` would be needed */
  | { missing: true; material: RepairMaterial; grade: MaterialGrade; count: number };

/** Pieces a repair of `points` uses needs: whole pieces, at least one */
export const piecesFor = (points: number, perPiece: number): number => Math.max(1, Math.ceil(Math.max(0, points) / Math.max(1, perPiece)));

/**
 * The material a repair uses: the lowest sufficient grade of the item's
 * material the character carries enough of (a better grade mends more per
 * piece); otherwise what is missing in the grade the item needs.
 */
export function chooseMaterial(held: readonly HeldMaterial[], material: RepairMaterial, grade: MaterialGrade, points: number): MaterialChoice {
  const candidates = held
    .filter((entry) => entry.repairs.material === material && gradeRank(entry.repairs.grade) >= gradeRank(grade) && entry.held > 0)
    .sort((a, b) => gradeRank(a.repairs.grade) - gradeRank(b.repairs.grade));
  for (const entry of candidates) {
    const count = piecesFor(points, entry.repairs.points);
    if (entry.held >= count) return { ref: entry.ref, ...(entry.condition ? { condition: entry.condition } : {}), count, grade: entry.repairs.grade };
  }
  return { missing: true, material, grade, count: piecesFor(points, MATERIAL_POINTS[grade]) };
}
