/** Rolls and offers for own characters under "Needs you" (src/lib/ui/needsYou.ts); loads only when something waits */
import Button from '../../base/Button';
import type { NeedsYouRow } from '../../../lib/ui/needsYou';
import AttentionRow from './AttentionRow';

export default function OwnNeeds({ rows }: { rows: readonly NeedsYouRow[] }) {
  return (
    <ul className="space-y-2">
      {rows.map(({ key, icon, text, openLabel, open }) =>
        typeof open === 'string' ? (
          <AttentionRow key={key} icon={icon} text={text} href={open} linkLabel={openLabel} />
        ) : (
          <AttentionRow key={key} icon={icon} text={text}>
            <Button size="sm" variant="ghost" icon="arrow-right" onClick={open}>
              {openLabel}
            </Button>
          </AttentionRow>
        ),
      )}
    </ul>
  );
}
