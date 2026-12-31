/**
 * Which campaign's quests mark the items of a sheet (plan
 * 20261221_plan_next_stage/07, phase 3b): the page that shows the sheet knows
 * the campaign and its modules and stands around it with
 * `SheetQuestsProvider`; the inventory tab reads it through `useQuestMarks`.
 * Null outside a campaign and while the module is off.
 */
import { createContext, useMemo, type ReactNode } from 'react';
import type { Identity } from '../../lib/crypto/identity';

export interface SheetQuests {
  campaignId: string;
  identity: Identity;
}

export const SheetQuestsContext = createContext<SheetQuests | null>(null);

/** `campaignId`: null where the campaign has no quests */
export function SheetQuestsProvider({ campaignId, identity, children }: { campaignId: string | null; identity: Identity; children: ReactNode }) {
  const value = useMemo(() => (campaignId ? { campaignId, identity } : null), [campaignId, identity]);
  return <SheetQuestsContext.Provider value={value}>{children}</SheetQuestsContext.Provider>;
}
