/**
 * The world register of a campaign in an island (phase W0): opens every node
 * the reader can see once, keeps the graph live through useRealtime.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { loadWorldGraph, type WorldGraph } from '../../lib/world';

const LIVE_TABLES = ['campaign_content'] as const;
/** A load that failed is tried once more: without it an entry just saved would be missing and its view would close */
const AGAIN_MS = 1000;

export function useWorldGraph(campaignId: string, keys: CampaignKeys | null, identity: Identity, lang: string): { graph: WorldGraph | null; reload: () => Promise<void> } {
  const [graph, setGraph] = useState<WorldGraph | null>(null);
  /** Requests overlap (a signal while something is saved): an answer that left later is never replaced by an older one */
  const turns = useRef({ asked: 0, shown: 0 });
  const reload = useCallback(async () => {
    if (!keys) return;
    const load = async () => {
      const turn = ++turns.current.asked;
      const next = await loadWorldGraph(campaignId, keys, identity, lang);
      if (turn < turns.current.shown) return;
      turns.current.shown = turn;
      setGraph(next);
    };
    try {
      await load().catch(async () => {
        await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
        await load();
      });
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
