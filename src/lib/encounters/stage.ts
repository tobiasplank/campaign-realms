/**
 * The fight's stage layout (plan 20261215_plan_session_one_feedback.md, S1):
 * the turn in a middle of fixed width, combatants and the log in panels to
 * its left and right. Which panels are open is a device choice, stored in
 * localStorage, never campaign data.
 */
import { objectWith } from '../validate';

export type StagePanel = 'combatants' | 'log';
export type StagePanels = Record<StagePanel, boolean>;

export const STAGE_STORAGE_KEY = 'realm-fight-panels';
export const STAGE_PANELS_DEFAULT: StagePanels = { combatants: true, log: true };

/**
 * Smallest stage width in pixels that holds both panels beside the middle
 * (16rem + 46rem + 16rem and two 0.75rem gaps). Narrower stages open the
 * panels as drawers, so opening one never squeezes the turn.
 */
export const STAGE_WIDE_MIN = (16 + 46 + 16 + 1.5) * 16;

/** Strict reader of the stored choice; anything else gives the default */
export function parseStagePanels(raw: string | null): StagePanels {
  if (!raw) return STAGE_PANELS_DEFAULT;
  try {
    const value = objectWith(JSON.parse(raw), ['combatants', 'log']);
    if (!value || typeof value.combatants !== 'boolean' || typeof value.log !== 'boolean') return STAGE_PANELS_DEFAULT;
    return { combatants: value.combatants, log: value.log };
  } catch {
    return STAGE_PANELS_DEFAULT;
  }
}
