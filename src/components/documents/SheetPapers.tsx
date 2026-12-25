/**
 * What papers need outside of the documents page (plan
 * 20261221_plan_next_stage/07, phase 3): on a character sheet and in a party's
 * chest. The page that shows the sheet knows
 * the campaign and stands around it with `SheetPapersProvider`; the inventory
 * tab hands the values to `SheetDocuments`, which loads on its own. Null
 * outside a campaign and while the module is off.
 */
import { createContext, useMemo, type ReactNode } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignModules } from '../../types/database.types';

/** Mentions on papers lead to codex and quests only while those are on */
export type PaperModules = Pick<CampaignModules, 'handouts' | 'codex' | 'quests'>;

export interface PaperPlace {
  campaignId: string;
  campaignPublicId: string;
  identity: Identity;
  /** The reader has a DM role */
  isDm: boolean;
  modules: PaperModules;
}

export interface SheetPapers extends PaperPlace {
  characterId: string;
}

export const SheetPapersContext = createContext<SheetPapers | null>(null);

interface ProviderProps extends Omit<SheetPapers, 'campaignId' | 'campaignPublicId' | 'modules'> {
  campaign: { id: string; publicId: string; modules: PaperModules } | null;
  children: ReactNode;
}

export function SheetPapersProvider({ campaign, characterId, identity, isDm, children }: ProviderProps) {
  const value = useMemo(
    () => (campaign?.modules.handouts ? { campaignId: campaign.id, campaignPublicId: campaign.publicId, modules: campaign.modules, characterId, identity, isDm } : null),
    [campaign, characterId, identity, isDm],
  );
  return <SheetPapersContext.Provider value={value}>{children}</SheetPapersContext.Provider>;
}
