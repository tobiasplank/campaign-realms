/**
 * Views that change by themselves wait until nobody is in the middle of
 * something: an open dialog (an attack, a rest, a companion) keeps the values
 * it was opened with (live changes of DM roles, src/components/character/LiveEdit.tsx).
 */
const LOOK_AGAIN_MS = 500;

const dialogOpen = (): boolean => document.querySelector('dialog[open]') !== null;

/** Resolves once `busy` says no; at once when it does already */
export async function untilCalm(busy: () => boolean = dialogOpen): Promise<void> {
  while (busy()) await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
}
