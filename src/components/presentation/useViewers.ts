/** Says that this member looks at the table while the page is in sight; DM roles get the names of who does (plan 07b) */
import { useEffect, useState } from 'react';
import { fetchWire } from '../../lib/api/client';
import { arr, looseObject, nullable, str } from '../../lib/api/wire';
import { VIEWER_BEAT_MS } from '../../lib/presentation/viewers';

const answerWire = looseObject({ names: nullable(arr(str)) });

export function useViewers(campaignId: string): string[] | null {
  const [names, setNames] = useState<string[] | null>(null);
  useEffect(() => {
    let active = true;
    const beat = () => {
      if (document.visibilityState !== 'visible') return;
      fetchWire(`/api/campaigns/${campaignId}/table-viewers`, { method: 'POST' }, answerWire, (status) => new Error(`status ${status}`)).then(
        (answer) => active && setNames(answer.names),
        // The table works without; the next beat tries again
        (err: unknown) => console.error('[presentation] Asking who looks at the table failed:', err instanceof Error ? err.name : 'unknown'),
      );
    };
    beat();
    const timer = window.setInterval(beat, VIEWER_BEAT_MS);
    document.addEventListener('visibilitychange', beat);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [campaignId]);
  return names;
}
