/**
 * One SRD stat block for a view, with a way to try again when the file with
 * the stat blocks could not be loaded (src/lib/companions/creatures.ts).
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import '../../i18n/parts/base';
import type { TranslationDictionary } from '../../i18n/en';
import { loadStatBlock, type CreatureStatBlock } from '../../lib/companions/creatures';

export interface AskedStatBlock {
  /** `undefined` while loading, null when there is none */
  block: CreatureStatBlock | null | undefined;
  failed: boolean;
  retry: () => void;
}

export function useStatBlock(slug: string | null): AskedStatBlock {
  const [answer, setAnswer] = useState<{ slug: string | null; block: CreatureStatBlock | null; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (slug === null) return;
    let active = true;
    loadStatBlock(slug).then(
      (block) => active && setAnswer({ slug, block, failed: false }),
      () => active && setAnswer({ slug, block: null, failed: true }),
    );
    return () => {
      active = false;
    };
  }, [slug, attempt]);
  const retry = useCallback(() => {
    setAnswer(null);
    setAttempt((count) => count + 1);
  }, []);
  if (slug === null) return { block: null, failed: false, retry };
  const current = answer?.slug === slug ? answer : null;
  return { block: current?.failed ? null : current?.block, failed: current?.failed ?? false, retry };
}

export function StatBlockFailed({ dictionary, retry }: { dictionary: TranslationDictionary; retry: () => void }) {
  return (
    <div className="space-y-3">
      <Alert tone="danger">{dictionary.srdEntry.errors.statBlocksFailed}</Alert>
      <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={retry}>
        {dictionary.srdEntry.retry}
      </Button>
    </div>
  );
}
