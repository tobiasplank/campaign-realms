/**
 * What a character in a campaign carries, for the sheet (phase L): the
 * starting equipment plus the inventory ledger, with the item conditions of
 * the campaign. Armor Class and weapon attacks are derived from it.
 */
import { applyInventoryChanges, type CountedChange } from '../campaign/inventory';
import type { CurrencyBook } from '../campaign/currency';
import type { CharacterBuild, CharacterSheet, InventoryEntry } from '../rules/srd521/types';
import { deriveCharacterSheet, type SheetContext } from '../rules/srd521/derive';
import type { RulesContent } from '../rules/srd521/content';
import { withRestChoices } from '../rules/srd521/restChoices';
import { wornFromState } from '../play/equipment';
import type { CharacterPlayState } from '../play/state';
import { activeStages, defaultStage, type ConditionSettings } from './conditions';

export interface CarriedSource {
  changes: readonly CountedChange[];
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
  return {
    ...(sheet.carried ? { carried: sheet.carried } : {}),
    ...(sheet.itemConditions ? { conditions: sheet.itemConditions } : {}),
    ...(sheet.worn ? { worn: sheet.worn } : {}),
    ...(sheet.attuned ? { attuned: sheet.attuned } : {}),
  };
}

/** What a campaign sheet of play adds to the approved build: the ledger and the play state */
export interface PlaySheetInput {
  /** Changes of the inventory ledger; absent when the reader can't read it */
  ledger?: CarriedSource | null;
  /** Revision of the stored sheet the build is from (`restPicks`) */
  revision?: number;
  /** Worn items, attunement and rest choices from the play state */
  play?: Pick<CharacterPlayState, 'equipped' | 'restChoices' | 'restBase' | 'attuned'> | null;
}

/**
 * The sheet at the table (audit WP-16): carried items and their conditions
 * from the ledger, then worn armor and Shield (paper doll) and the picks
 * changed after rests, in the same steps as `useCampaignSheet` and
 * `PlayableSheet`. Never derive campaign Armor Class from the starting
 * equipment alone.
 */
export function campaignPlaySheet(build: CharacterBuild, content: RulesContent, input: PlaySheetInput): CharacterSheet {
  const base = deriveCharacterSheet(build, content);
  const sheet = input.ledger ? deriveCharacterSheet(build, content, campaignSheetContext(base.equipment, input.ledger)) : base;
  const play = input.play;
  const worn = play ? wornFromState(play.equipped, sheet.carried ?? sheet.equipment.items, !!sheet.itemConditions, (ref) => content.get('item', ref)) : null;
  if (!play) return sheet;
  const effective = play.restChoices ? withRestChoices(build, play.restChoices, content, play.restBase, input.revision) : build;
  // With a play state attunement is tracked: items that require it work only while attuned
  return deriveCharacterSheet(effective, content, { ...sheetContextOf(sheet), ...(worn ? { worn } : {}), attuned: play.attuned ?? [] });
}
