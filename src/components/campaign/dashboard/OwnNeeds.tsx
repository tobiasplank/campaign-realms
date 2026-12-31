/** Rolls and offers for own characters under "Needs you" (src/lib/ui/needsYou.ts); loads only when something waits */
import Button from '../../base/Button';
import type { NeedsYouRow } from '../../../lib/ui/needsYou';
import AttentionRow from './AttentionRow';

export default function OwnNeeds({ rows }: { rows: readonly NeedsYouRow[] }) {
  return (
    <ul className="realm-list-rule">
      {rows.map(({ key, text, openLabel, open }) =>
        typeof open === 'string' ? (
          <AttentionRow key={key} text={text} href={open} linkLabel={openLabel} />
        ) : (
          <AttentionRow key={key} text={text}>
            <Button size="sm" variant="ghost" onClick={open}>
              {openLabel}
            </Button>
          </AttentionRow>
        ),
      )}
    </ul>
  );
}
