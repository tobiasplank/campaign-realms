/** Words or codes to keep, shown once upon parchment: the recovery words of the vault and the recovery codes of the app */
import '../../styles/words.css';
import type { CSSProperties } from 'react';
import { deckle } from '../../lib/home/road';

/** Numbered from top to bottom in two columns, so nobody writes them down in the wrong order */
export default function PaperList({ entries, label }: { entries: readonly string[]; label: string }) {
  return (
    <ol className="realm-paper-list" aria-label={label} style={{ '--deckle': deckle(3, 34, 22, 4), '--paper-rows': Math.ceil(entries.length / 2), '--paper-number': `${String(entries.length).length}ch` } as CSSProperties}>
      {entries.map((entry, index) => (
        <li key={index}>
          <small aria-hidden="true">{index + 1}</small>
          <span className="select-all">{entry}</span>
        </li>
      ))}
    </ol>
  );
}
