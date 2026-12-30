/** Attack or damage of a weapon or creature: the word small, the value large; a button while it can be rolled (sheet.css) */
import '../../../styles/play.css';
import '../../../styles/sheet.css';

export default function RollValue({ term, value, label, onRoll, ready = false }: { term: string; value: string; label: string; onRoll?: () => void; ready?: boolean }) {
  const inner = (
    <>
      <span className="text-2xs text-fg-secondary">{term}</span> <span className="realm-num text-xl font-semibold">{value}</span>
    </>
  );
  if (!onRoll) return <span className="realm-weapon-card__roll">{inner}</span>;
  return (
    <button type="button" className="realm-weapon-card__roll realm-rollable realm-cover__keep" data-ready={ready || undefined} aria-label={label} onClick={onRoll}>
      {inner}
    </button>
  );
}
