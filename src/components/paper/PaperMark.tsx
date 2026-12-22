/**
 * How a quest ended, on its paper (plan 20261221_plan_next_stage/02, 6.3):
 * green stamp, red stamp with a tear, crossed out by hand, crooked grey
 * stamp, or faded ink on yellowed paper. The mark always carries its word.
 * The paper around it names the ending in `data-end`; `data-mark` lets the
 * mark wait for the opening ('wait') and come down once ('play').
 */
import type { ReactNode } from 'react';
import type { QuestEnding } from '../../lib/quests/quest';

export function PaperMark({ ending, label, note }: { ending: QuestEnding; label: string; note?: string | null }) {
  return (
    <div className={`realm-mark realm-mark--${ending}`}>
      <span className="realm-mark__stamp">{label}</span>
      {note && <p className="realm-mark__note">{note}</p>}
    </div>
  );
}

/** Everything written on the paper; dropped quests are crossed out over it */
export function PaperInk({ ending, className = '', children }: { ending: QuestEnding | null; className?: string; children: ReactNode }) {
  return (
    <div className={`realm-ink ${className}`}>
      {children}
      {ending === 'abandoned' && (
        <svg className="realm-mark-cross" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="realm-mark-cross__a" d="M4 9C20 22 47 49 71 71 82 81 92 90 97 93 90 91 78 84 66 73 44 53 19 27 4 9Z" />
          <path className="realm-mark-cross__b" d="M95 6C82 21 60 44 38 65 25 77 12 88 4 94 13 90 29 79 41 68 63 47 84 24 95 6Z" />
        </svg>
      )}
    </div>
  );
}

/** The tear of a failed quest, over the right edge of the sheet */
export function PaperTear() {
  return (
    <svg className="realm-mark-tear" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path className="realm-mark-tear__edge" d="M54 -2 47 12 58 22 41 36 50 47 33 61 40 71 24 84 14 99 34 88 52 75 47 64 66 50 57 39 77 25 66 14 84 -2Z" />
      <path className="realm-mark-tear__gap" d="M59 -2 52 12 62 22 46 36 54 47 38 61 44 71 29 83 14 99 31 86 47 74 42 63 61 49 52 38 71 24 61 13 77 -2Z" />
    </svg>
  );
}
