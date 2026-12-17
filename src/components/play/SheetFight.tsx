/**
 * The sheet in the fight (plan 20261215_plan_session_one_feedback.md, S2):
 * while the character fights, `PlaySession` provides this context and the
 * sheet's weapon and spell cards hand their choice to the fight page instead
 * of rolling beside the fight (`src/lib/encounters/sheetAct.ts`).
 */
import { createContext, useContext } from 'react';
import type { SheetAct } from '../../lib/encounters/sheetAct';

export interface SheetFight {
  /** Opens the fight's action panel with the weapon or spell */
  act: (act: SheetAct) => void;
}

export const SheetFightContext = createContext<SheetFight | null>(null);

/** Null unless the sheet's character fights in the running encounter */
export function useSheetFight(): SheetFight | null {
  return useContext(SheetFightContext);
}
