/**
 * What stands in place of a character sheet that is not open (yet): calm
 * loading while it may still open, a way to try again after a failed request,
 * and only once it is certain that the reader can't open it
 * (src/lib/characters/sheetAccess.ts).
 */
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';

/** After this long the reader learns what the page waits for */
const EXPLAIN_MS = 4_000;

interface SheetClosedProps {
  state: 'loading' | 'key' | 'failed' | 'denied';
  /** Why the reader can't open it, and what helps */
  denied?: { title: string; text: string };
  onRetry: () => void;
  dictionary: TranslationDictionary;
}

export default function SheetClosed({ state, denied, onRetry, dictionary }: SheetClosedProps) {
  const t = dictionary.characters.review;
  const explain = useDelayedFlag(state === 'key', EXPLAIN_MS);
  if (state === 'failed') return <LoadFailed text={t.sheetFailed} onRetry={onRetry} dictionary={dictionary} />;
  return (
    <section className="p-5 rounded-xl border border-line realm-surface">
      {state === 'denied' ? (
        denied && (
          <div className="space-y-2">
            <p className="font-semibold text-fg">{denied.title}</p>
            <p className="text-sm text-fg-secondary">{denied.text}</p>
          </div>
        )
      ) : (
        <div role="status" className="space-y-1 py-6 text-center text-sm text-fg-muted">
          <p className="flex items-center justify-center gap-2">
            <Icon name="loader" className="animate-spin text-accent" />
            {t.sheetOpening}
          </p>
          {explain && <p className="text-xs">{t.sheetKey}</p>}
        </div>
      )}
    </section>
  );
}

/** A request failed: says so and tries again */
export function LoadFailed({ text, onRetry, dictionary }: { text: string; onRetry: () => void; dictionary: TranslationDictionary }) {
  return (
    <Alert tone="warning">
      <span className="flex flex-wrap items-center justify-between gap-3">
        <span>{text}</span>
        <Button type="button" size="sm" variant="secondary" icon="rotate-ccw" onClick={onRetry}>
          {dictionary.srdEntry.retry}
        </Button>
      </span>
    </Alert>
  );
}
