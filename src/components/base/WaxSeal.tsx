/**
 * A wax seal (plan 20261219_plan_ui_feedback_round, F3/F4): closes quest
 * letters and scrolls and marks approved characters. Decorative only.
 */
const SEAL_PATH = 'M30 3c5 0 7 3 11 4s8 1 10 5 0 8 2 12-1 8-3 11-1 8-5 10-7 1-11 3-6 4-10 3-7-4-11-6-6-5-7-9 1-8 0-12 1-8 4-11 5-6 9-7 6-3 11-3z';

export default function WaxSeal({ fill = '#8f1c24', mark = '#c84049' }: { fill?: string; mark?: string }) {
  return (
    <svg viewBox="0 0 60 60" aria-hidden="true">
      <path d={SEAL_PATH} fill={fill} />
      <circle cx="30" cy="30" r="16" fill="none" stroke={mark} strokeWidth="2" />
      <path d="M30 20 36 30 30 40 24 30Z" fill={mark} />
    </svg>
  );
}

/** A plain disc of wax: buttons of a charter lay their icon on it */
export function WaxDisc() {
  return (
    <svg viewBox="0 0 60 60" aria-hidden="true">
      <path d={SEAL_PATH} fill="#7a141c" />
      <circle cx="30" cy="30" r="17" fill="none" stroke="#b23a42" strokeWidth="2" />
    </svg>
  );
}
