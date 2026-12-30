/** Words or codes to keep, shown once upon parchment: the recovery words of the vault and the recovery codes of the app */
import '../../styles/words.css';
import type { CSSProperties } from 'react';
import { deckle } from '../../lib/home/road';

export default function PaperList({ entries, numbered = false, label }: { entries: readonly string[]; numbered?: boolean; label: string }) {
  const List = numbered ? 'ol' : 'ul';
  return (
    <List className="realm-paper-list" aria-label={label} data-numbered={numbered || undefined} style={{ '--deckle': deckle(3, 34, 22, 4) } as CSSProperties}>
      {entries.map((entry, index) => (
        <li key={index}>
          {numbered && <small aria-hidden="true">{index + 1}</small>}
          <span className="select-all">{entry}</span>
        </li>
      ))}
    </List>
  );
}
