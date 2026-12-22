/**
 * The sheet in the fight (plan 20261215_plan_session_one_feedback.md, S2):
 * while a character fights, its sheet's weapon and spell cards don't roll on
 * their own but open the fight's action panel with that weapon or spell, so
 * every roll in the fight goes through the encounter's events (one code
 * path). The choice travels to the fight page through the tab's handoff as a
 * reference, never as a name, and the fight page finds its own option for it.
 */

/** What a sheet card asks the fight's panel to open */
export interface SheetAct {
  kind: 'attack' | 'spell' | 'feature';
  /** The weapon's item reference (or the Unarmed Strike), the spell's reference or the key of a feature's action */
  ref: string;
}

/** Longest handoff value */
export const SHEET_ACT_MAX = 300;

/** Handoff target of a character's sheet action */
export const sheetActTarget = (characterId: string) => `fight-act:${characterId}`;

export function encodeSheetAct(act: SheetAct): string {
  return `${act.kind}:${act.ref}`;
}

/** Reads a handoff value; null on anything else */
export function parseSheetAct(value: string | null): SheetAct | null {
  if (!value) return null;
  const split = value.indexOf(':');
  if (split < 0) return null;
  const kind = value.slice(0, split);
  const ref = value.slice(split + 1);
  if ((kind !== 'attack' && kind !== 'spell' && kind !== 'feature') || ref === '' || ref.length > SHEET_ACT_MAX || /\s/.test(ref)) return null;
  return { kind, ref };
}
