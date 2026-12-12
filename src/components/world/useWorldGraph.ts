/**
 * The world register of a campaign in an island (phase W0): opens every node
 * the reader can see once, keeps the graph live through useRealtime.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { loadWorldGraph, type WorldGraph } from '../../lib/world';

const LIVE_TABLES = ['campaign_content'] as const;

export function useWorldGraph(campaignId: string, keys: CampaignKeys | null, identity: Identity, lang: string): { graph: WorldGraph | null; reload: () => Promise<void> } {
  const [graph, setGraph] = useState<WorldGraph | null>(null);
  const reload = useCallback(async () => {
    if (!keys) return;
    try {
      setGraph(await loadWorldGraph(campaignId, keys, identity, lang));
    } catch (err) {
      console.error('[world] Loading the world register failed:', err);
    }
  }, [campaignId, keys, identity, lang]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload(), { enabled: keys !== null, throttleMs: 1000 });
  return { graph, reload };
}
