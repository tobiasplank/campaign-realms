/**
 * The derived sheet of a character; in a campaign with its carried items and
 * the item conditions in force (phase L), so Armor Class and attacks follow
 * the inventory ledger.
 */
import { useMemo } from 'react';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterBuild, CharacterSheet } from '../../lib/rules/srd521/types';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { campaignSheetContext } from '../../lib/items/carried';
import type { InventoryLedgerView } from './useInventoryLedger';

export function useCampaignSheet(build: CharacterBuild | null, content: RulesContent, inventory: InventoryLedgerView | null): CharacterSheet | null {
  const base = useMemo(() => (build ? deriveCharacterSheet(build, content) : null), [build, content]);
  return useMemo(() => {
    if (!build || !base || !inventory) return base;
    return deriveCharacterSheet(build, content, campaignSheetContext(base.equipment, inventory));
  }, [build, base, content, inventory]);
}
