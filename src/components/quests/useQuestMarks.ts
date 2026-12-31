/**
 * The quests that protect items, for the inventory tab and the party's chest
 * (plan 20261221_plan_next_stage/07, phase 3b). Everything about reading
 * quests loads on its own once one of them is open. Marks are only a hint: while they
 * can't be loaded, items look and behave as without quests.
 */
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import type { QuestMark } from '../../lib/quests/questItems';
import type { Leaving, QuestProtection } from '../../lib/quests/questMarks';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { SheetQuestsContext, type SheetQuests } from './SheetQuests';

const NONE: QuestProtection = { signs: () => [], short: () => null, asks: async () => null };
const TABLES = ['campaign_content', 'campaign_keys'] as const;

async function load({ campaignId, identity }: SheetQuests): Promise<QuestProtection> {
  const [quests, keys] = await Promise.all([import('../../lib/quests/questMarks'), ensureCampaignKeys(campaignId, identity)]);
  return quests.loadQuestProtection(campaignId, keys, identity);
}

export interface QuestMarks extends Pick<QuestProtection, 'signs' | 'short'> {
  /** The quest to ask about before pieces are thrown away, once the marks are there; without a character of the reader's own only what stays in this inventory counts */
  asks: (leaving: Leaving, characterId: string | null) => Promise<QuestMark | null>;
}

/** `active`: there are items of a campaign to mark */
export function useQuestMarks(active: boolean): QuestMarks {
  const place = useContext(SheetQuestsContext);
  const source = active ? place : null;
  const [marks, setMarks] = useState(NONE);
  // What was asked for last; answers with what stood before when it fails
  const newest = useRef(Promise.resolve(NONE));
  const reload = useCallback(() => {
    if (!source) return;
    const before = newest.current;
    const next = load(source).catch((err: unknown) => {
      console.error('[inventory] Loading the items of quests failed:', err instanceof Error ? err.name : 'unknown');
      return before;
    });
    newest.current = next;
    void next.then((loaded) => {
      if (newest.current === next) setMarks(loaded);
    });
  }, [source]);
  useEffect(() => {
    reload();
    return () => {
      newest.current = Promise.resolve(NONE);
      setMarks(NONE);
    };
  }, [reload]);
  useRealtime(source?.campaignId ?? null, TABLES, reload, { enabled: source !== null, throttleMs: 5000, catchUp: true });
  const asks = useCallback(async (leaving: Leaving, characterId: string | null) => {
    const protection = await newest.current;
    return characterId === null ? protection.short(leaving) : protection.asks(leaving, characterId);
  }, []);
  return { signs: marks.signs, short: marks.short, asks };
}
