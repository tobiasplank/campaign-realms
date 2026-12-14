/**
 * What a character in a campaign carries, for the sheet (phase L): the
 * starting equipment plus the inventory ledger, with the item conditions of
 * the campaign. Armor Class and weapon attacks are derived from it.
 */
import { applyInventoryChanges, type InventoryChange } from '../campaign/inventory';
import type { CurrencyBook } from '../campaign/currency';
import type { CharacterSheet, InventoryEntry } from '../rules/srd521/types';
import type { SheetContext } from '../rules/srd521/derive';
import { activeStages, defaultStage, type ConditionSettings } from './conditions';

export interface CarriedSource {
  changes: readonly InventoryChange[];
  book: CurrencyBook;
  conditions: ConditionSettings;
}

/** The stage of items without one, or null while conditions are off */
export function defaultConditionOf(settings: ConditionSettings | null | undefined): string | null {
  return defaultStage(activeStages(settings))?.id ?? null;
}

export function campaignSheetContext(equipment: CharacterSheet['equipment'], source: CarriedSource): SheetContext {
  const stages = activeStages(source.conditions);
  const holdings = applyInventoryChanges(equipment, source.changes, source.book, defaultConditionOf(source.conditions));
  // Free-text lines have no rules data; only catalog items count for the sheet
  const carried: InventoryEntry[] = holdings.items.flatMap((line) =>
    'ref' in line ? [{ item: line.ref, quantity: line.quantity, ...(line.condition ? { condition: line.condition } : {}) }] : [],
  );
  return { carried, conditions: stages.length > 0 ? { stages, weaponPenalty: source.conditions.weaponPenalty } : null };
}

/** The context a sheet was derived with, to derive a variant of it (rest choices) */
export function sheetContextOf(sheet: CharacterSheet): SheetContext {
  return { ...(sheet.carried ? { carried: sheet.carried } : {}), ...(sheet.itemConditions ? { conditions: sheet.itemConditions } : {}), ...(sheet.worn ? { worn: sheet.worn } : {}) };
}
