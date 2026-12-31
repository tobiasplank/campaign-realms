/**
 * The quests items belong to, for the inventory tab and the party's chest
 * (plan 20261221_plan_next_stage/07, phase 3b). Everything about reading
 * quests loads on its own once one of them is open. Marks are only a hint: while they
 * can't be loaded, items look and behave as without quests.
 */
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import type { HeldItem } from '../../lib/campaign/inventory';
import type { QuestMark } from '../../lib/quests/questItems';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { SheetQuestsContext, type SheetQuests } from './SheetQuests';

interface Marks {
  /** Titles of the quests, each once */
  titles: (item: HeldItem) => readonly string[];
  warning: (item: HeldItem) => QuestMark | null;
}

const NONE: Marks = { titles: () => [], warning: () => null };
const TABLES = ['campaign_content', 'campaign_keys'] as const;

async function load({ campaignId, identity }: SheetQuests): Promise<Marks> {
  const [quests, keys] = await Promise.all([import('../../lib/quests/questMarks'), ensureCampaignKeys(campaignId, identity)]);
  const marks = await quests.loadQuestMarks(campaignId, keys, identity);
  return { titles: (item) => [...new Set(quests.marksOf(marks, item).map(({ title }) => title))], warning: (item) => quests.warningOf(marks, item) };
}

export interface QuestMarks extends Marks {
  /** The quest to ask about before the item is thrown away, once the marks are there */
  settled: (item: HeldItem) => Promise<QuestMark | null>;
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
  const settled = useCallback(async (item: HeldItem) => (await newest.current).warning(item), []);
  return { ...marks, settled };
}
