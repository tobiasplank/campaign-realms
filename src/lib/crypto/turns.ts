/**
 * Many signature checks in a row must not stop the page (package S5 of
 * documentation/20261223_audit_2a_fixplan.md): content that arrives together
 * is opened together, and every check takes 5 ms on a computer and four
 * times as long on a phone. `freeTurn` lets the page draw and answer in
 * between.
 */

/** Work after which the page gets its turn */
const TURN_MS = 40;
let began = 0;

/** Goes on at once while the current stretch of work is short, otherwise after the page had its turn */
export async function freeTurn(): Promise<void> {
  if (performance.now() - began < TURN_MS) return;
  await new Promise((resolve) => setTimeout(resolve));
  began = performance.now();
}
