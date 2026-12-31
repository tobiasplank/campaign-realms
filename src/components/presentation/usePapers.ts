/**
 * DM roles: the quests and documents that can be presented (plan 07b). They
 * are loaded once `needed` (the list opens, or something of theirs waits or
 * lies on the table) and again when the content of the campaign changes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Locale } from '../../i18n';
import type { Opened } from '../../lib/presentation/store';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { PaperAreas, PresentPaper } from './loadPapers';

const TABLES = ['campaign_content', 'campaign_document_seals'] as const;

export interface Papers {
  /** Null while they load */
  list: readonly PresentPaper[] | null;
  failed: boolean;
  /** Both kinds are there: a row that is none of them is gone */
  complete: boolean;
  /** The newest state of one; undefined when it is gone */
  fresh: (id: string) => Promise<PresentPaper | undefined>;
  reload: () => Promise<void>;
}

export function usePapers(context: Opened, areas: PaperAreas, needed: boolean, lang: Locale): Papers {
  const [list, setList] = useState<PresentPaper[] | null>(null);
  const [failed, setFailed] = useState(false);
  const run = useRef(0);
  const { quests, documents } = areas;
  const load = useCallback(async () => {
    const mine = ++run.current;
    const { loadPapers } = await import('./loadPapers');
    const papers = await loadPapers(context, { quests, documents }, lang);
    if (mine === run.current) {
      setList(papers);
      setFailed(false);
    }
    return papers;
  }, [context, quests, documents, lang]);
  const reload = useCallback(async () => {
    try {
      await load();
    } catch (err) {
      console.error('[presentation] Loading quests and documents failed:', err instanceof Error ? err.name : 'unknown');
      setFailed(true);
    }
  }, [load]);
  const wanted = needed && (quests || documents);
  useEffect(() => {
    if (wanted) void reload();
  }, [wanted, reload]);
  useRealtime(context.campaignId, TABLES, () => void reload(), { enabled: wanted, throttleMs: 2000 });
  const fresh = useCallback(async (id: string) => (await load()).find((paper) => paper.id === id), [load]);
  return { list: quests || documents ? list : [], failed: failed && list === null, complete: quests && documents && list !== null, fresh, reload };
}
