/**
 * What the campaign of an open sheet disabled, for pickers that read lists
 * outside the rules content (the creatures of companions). Given by
 * CampaignRulesGate.tsx; outside a campaign nothing is disabled.
 */
import { createContext, useContext } from 'react';

const NONE: ReadonlySet<string> = new Set();

/** Keys as the ruleset manifest lists them (`excluded`) */
export const DisabledEntriesContext = createContext<ReadonlySet<string>>(NONE);

export const useDisabledEntries = (): ReadonlySet<string> => useContext(DisabledEntriesContext);
