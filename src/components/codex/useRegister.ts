/**
 * The entries of the world beside the articles of the wiki (places and
 * organizations, stage 3): where an article belongs stands with its entry.
 * Loads after the articles and keeps up to date; an article whose entry the
 * reader can't open keeps what it says itself.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { WorldGraph } from '../../lib/world';
import type { ArticleConnections } from '../../lib/world/articles';
import type { WikiItem } from '../../lib/wiki/graph';

type Lib = typeof import('../../lib/world/register');

export interface Register {
  graph: WorldGraph | null;
  /** It could not be loaded; the wiki goes on without it */
  failed: boolean;
  reload: () => Promise<void>;
  connect: <T extends WikiItem>(items: readonly T[]) => { items: readonly T[]; entries: ReadonlyMap<string, ArticleConnections> };
}

const LIVE_TABLES = ['campaign_content'] as const;
const NONE: ReadonlyMap<string, ArticleConnections> = new Map();

export function useRegister(campaignId: string, keys: CampaignKeys | null, identity: Identity, lang: string): Register {
  const [state, setState] = useState<{ graph: WorldGraph; lib: Lib } | null>(null);
  const [failed, setFailed] = useState(false);
  /** An answer that left later is never replaced by an older one */
  const turns = useRef({ asked: 0, shown: 0 });
  const reload = useCallback(async () => {
    if (!keys) return;
    const turn = ++turns.current.asked;
    try {
      const lib = await import('../../lib/world/register');
      const graph = await lib.loadWorldGraph(campaignId, keys, identity, lang);
      if (turn < turns.current.shown) return;
      turns.current.shown = turn;
      setState({ graph, lib });
      setFailed(false);
    } catch (err) {
      console.error('[codex] Loading the world register failed:', err instanceof Error ? err.name : 'unknown');
      setFailed(true);
    }
  }, [campaignId, keys, identity, lang]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload(), { enabled: keys !== null, throttleMs: 1000 });
  return useMemo(() => ({ graph: state?.graph ?? null, failed, reload, connect: (items) => (state ? state.lib.withEntries(items, state.graph) : { items, entries: NONE }) }), [state, failed, reload]);
}
