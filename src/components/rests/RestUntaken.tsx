/** Tells DM roles on a player's sheet that it doesn't hold the last rest of the group yet, so its values are the old ones. */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../base/Alert';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/rests';
import { fetchWaitingRests } from '../../lib/rests/wire';
import { useRealtime } from '../../lib/realtime/useRealtime';

const TABLES = ['campaign_rests', 'campaign_rest_characters'] as const;

export default function RestUntaken({ lang, campaignId, characterId }: { lang: Locale; campaignId: string; characterId: string }) {
  const [waits, setWaits] = useState(false);
  const load = useCallback(() => {
    fetchWaitingRests(campaignId, characterId)
      .then((rests) => setWaits(rests.length > 0))
      .catch((err: unknown) => console.error('[rests] Asking for waiting rests failed:', err));
  }, [campaignId, characterId]);
  useEffect(load, [load]);
  useRealtime(campaignId, TABLES, load, { throttleMs: 1000 });
  return waits ? <Alert tone="info">{getTranslations(lang).rests.sheetWaits}</Alert> : null;
}
