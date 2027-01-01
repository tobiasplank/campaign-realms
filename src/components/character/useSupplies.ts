/** Whether ammunition and provisions count in the page's campaign (src/lib/campaign/supplyRules.ts) */
import { useSyncExternalStore } from 'react';
import { ALL_SUPPLIES, type SupplyRules } from '../../lib/campaign/supplyRules';
import { onSuppliesChange, pageSupplies } from '../../lib/campaign/supplyRulesPage';

export const useSupplies = (): SupplyRules => useSyncExternalStore(onSuppliesChange, pageSupplies, () => ALL_SUPPLIES);
