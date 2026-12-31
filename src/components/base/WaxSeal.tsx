/**
 * A wax seal (plan 20261219_plan_ui_feedback_round, F3/F4): closes quest
 * letters, scrolls and documents. Decorative only; the wax colors are the `--wax-*`
 * properties of `src/styles/paper.css`.
 */
const SEAL_PATH = 'M30 3c5 0 7 3 11 4s8 1 10 5 0 8 2 12-1 8-3 11-1 8-5 10-7 1-11 3-6 4-10 3-7-4-11-6-6-5-7-9 1-8 0-12 1-8 4-11 5-6 9-7 6-3 11-3z';

export type WaxColor = 'red' | 'blue' | 'green' | 'black';

/** Painted wax with a leaf pressed into it; the other colors are the red one turned */
export default function WaxSeal({ color = 'red' }: { color?: WaxColor }) {
  return <span className={color === 'red' ? 'realm-wax-seal' : `realm-wax-seal realm-wax-seal--${color}`} aria-hidden="true" />;
}

/** A plain disc of wax: buttons of a charter lay their icon on it */
export function WaxDisc() {
  return (
    <svg viewBox="0 0 60 60" className="realm-wax" aria-hidden="true">
      <path className="realm-wax__body" d={SEAL_PATH} />
      <circle className="realm-wax__ring" cx="30" cy="30" r="17" />
    </svg>
  );
}
