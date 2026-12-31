/**
 * Choices changed at the table (`restChoices`) and edits of the sheet, kept
 * in order: the later one wins (`restPicks`). The owner's page brings both
 * together once it has the sheet: it notes what the sheet says of each
 * changed slot, also for slots chosen before that was noted, and takes over
 * what was edited since. The same on every device, and nothing the second
 * time, so two pages never undo each other.
 */
import { resolveBuild } from '../rules/srd521/choices';
import type { RulesContent } from '../rules/srd521/content';
import { restBaseOf, restOverride, restPicks, restSwapSlots } from '../rules/srd521/restChoices';
import type { CharacterBuild } from '../rules/srd521/types';
import { setRestChoice, type CharacterPlayState } from './state';

/** `sheet`: the revision of the stored sheet `build` is from */
export function settleRestChoices(state: CharacterPlayState, build: CharacterBuild, content: RulesContent, sheet: number): CharacterPlayState {
  const { restChoices, restBase } = state;
  if (!restChoices) return state;
  const slots = restSwapSlots(resolveBuild(build, content), content).filter(({ slot, stored }) => {
    const base = restBase?.[slot.id];
    // A page that still has an older sheet knows nothing the choice did not
    return restChoices[slot.id] && !(base && ((base.sheet ?? 0) > sheet || restOverride(base.picks, stored) === null));
  });
  return slots.reduce((next, swap) => {
    const { slot, picks, stored, always } = swap;
    const base = restBase?.[slot.id];
    const chosen = restChoices[slot.id];
    // Something chosen is not offered now, its content may only be away: the choice stays as it is and is put together on display
    if (chosen.some((value) => !slot.options?.includes(value) && !always.has(value))) return base ? next : setRestChoice(next, slot.id, chosen, restBaseOf(stored, sheet));
    const own = restOverride(picks, restPicks(swap, chosen, base, sheet));
    // Always prepared spells take no place, but count again once what prepares them goes
    const resting = chosen.filter((value) => always.has(value) && !(base?.picks.includes(value) && !stored.includes(value)));
    return setRestChoice(next, slot.id, own && [...resting, ...own], restBaseOf(stored, sheet));
  }, state);
}
