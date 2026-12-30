/**
 * What DM roles allow on the sheet at hand (src/lib/characters/allowances.ts),
 * handed down by `CampaignRulesGate`. Outside a campaign nothing is allowed
 * and nothing needs to be.
 */
import { createContext, useContext } from 'react';
import type { Allowance } from '../../lib/characters/allowances';

export interface Allowances {
  points: readonly Allowance[];
  /** It could not be loaded or opened: a point that shows as open may be allowed */
  unknown: boolean;
  /** It is stored, but nobody can read it any more: a DM role has to allow it again */
  damaged?: boolean;
}

export const NOTHING_ALLOWED: Allowances = { points: [], unknown: false };
export const ALLOWANCES_UNKNOWN: Allowances = { points: [], unknown: true };

export const AllowancesContext = createContext<Allowances>(NOTHING_ALLOWED);

export const useAllowances = (): Allowances => useContext(AllowancesContext);
