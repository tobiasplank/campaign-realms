/**
 * DM roles: things of other modules that can be presented (plan 07b). They
 * are loaded once `needed` (the list opens, or something of theirs waits or
 * lies on the table) and again when a table they are made from changes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Locale } from '../../i18n';
import type { Opened } from '../../lib/presentation/store';
import type { RealtimeTable } from '../../lib/realtime/signal';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { PresentMap } from './loadMapRows';
import type { PaperAreas, PresentPaper } from './loadPapers';

export interface Loaded<T> {
  /** Null while they load */
  list: readonly T[] | null;
  failed: boolean;
  /** Everything is there: a row that is none of them is gone */
  complete: boolean;
  /** The newest state of one; undefined when it is gone */
  fresh: (id: string) => Promise<T | undefined>;
  reload: () => Promise<void>;
}

export type Papers = Loaded<PresentPaper>;
/** `unclear`: ids on the table of maps that can't be opened right now; nothing is said about them */
export type Maps = Loaded<PresentMap> & { unclear: readonly string[] };

interface Answer<T> {
  list: T[];
  unclear?: string[];
}

const NOTHING: readonly never[] = [];

/** `on`: the module is on; `ask` and `tables` never change by themselves */
function useLoaded<T extends { id: string }>(context: Opened, ask: () => Promise<Answer<T>>, { on, needed, tables, throttleMs }: { on: boolean; needed: boolean; tables: readonly RealtimeTable[]; throttleMs: number }): Omit<Loaded<T>, 'complete'> & { unclear: readonly string[] } {
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  const list = answer?.list ?? null;
  const [failed, setFailed] = useState(false);
  const run = useRef(0);
  const load = useCallback(async () => {
    const mine = ++run.current;
    const found = await ask();
    if (mine === run.current) {
      setAnswer(found);
      setFailed(false);
    }
    return found.list;
  }, [ask]);
  const reload = useCallback(async () => {
    try {
      await load();
    } catch (err) {
      console.error('[presentation] Loading what can be presented failed:', err instanceof Error ? err.name : 'unknown');
      setFailed(true);
    }
  }, [load]);
  const wanted = on && needed;
  useEffect(() => {
    if (wanted) void reload();
  }, [wanted, reload]);
  useRealtime(context.campaignId, tables, () => void reload(), { enabled: wanted, throttleMs });
  const fresh = useCallback(async (id: string) => (await load()).find((row) => row.id === id), [load]);
  return { list: on ? list : NOTHING, failed: failed && list === null, fresh, reload, unclear: answer?.unclear ?? NOTHING };
}

const PAPER_TABLES = ['campaign_content', 'campaign_document_seals'] as const;

export function usePapers(context: Opened, { quests, documents }: PaperAreas, needed: boolean, lang: Locale): Papers {
  const ask = useCallback(async () => ({ list: await (await import('./loadPapers')).loadPapers(context, { quests, documents }, lang) }), [context, quests, documents, lang]);
  const loaded = useLoaded(context, ask, { on: quests || documents, needed, tables: PAPER_TABLES, throttleMs: 2000 });
  return { ...loaded, complete: quests && documents && loaded.list !== null };
}

const MAP_TABLES = ['campaign_content', 'campaign_map_fogs', 'campaign_map_views'] as const;

/** `lying`: only the map with this id on the table */
export function useMaps(context: Opened, on: boolean, needed: boolean, lang: Locale, lying?: string): Maps {
  const ask = useCallback(async () => (await import('./loadMapRows')).loadMapRows(context, lang, lying), [context, lang, lying]);
  const loaded = useLoaded(context, ask, { on, needed, tables: MAP_TABLES, throttleMs: 3000 });
  return { ...loaded, complete: on && loaded.list !== null };
}
