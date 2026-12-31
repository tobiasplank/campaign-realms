/**
 * Protected items of quests, for views that sell them or throw them away (plan
 * 20261221_plan_next_stage/07, phase 3b): the shop and the inventory show the
 * quest and ask when too few pieces would stay. Only what the reader's own
 * quests name counts, and only pieces the reader can see anyway. Load it with
 * `import()`, and only while the quests module is on: it brings everything
 * about reading quests along.
 */
import type { HeldItem } from '../campaign/inventory';
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { loadQuestBook } from '.';
import { marksOf, piecesOf, questMarks, shortOf, signsOf, type QuestMark, type QuestSignMark } from './questItems';

/** What stays when pieces of an item leave */
export interface Leaving {
  ref: string;
  /** Everything the character holds now */
  items: readonly HeldItem[];
  /** Pieces that go, with those already on their way out */
  count: number;
  /** Pieces on their way out of the member's other characters; without it what their waiting orders sell */
  elsewhere?: number;
}

export interface QuestProtection {
  signs: (item: HeldItem) => QuestSignMark[];
  /** The quest to ask about, judged by what the character alone keeps */
  short: (leaving: Leaving) => QuestMark | null;
  /** The same with the member's other characters and the chests of their parties, which load only when they can matter */
  asks: (leaving: Leaving, characterId: string) => Promise<QuestMark | null>;
}

/** So long the count of the others is taken for the next piece, too */
const COUNT_MS = 15_000;

/** Null where the character isn't the reader's own or nothing can be counted: then the character alone decides */
async function countOthers(campaignId: string, identity: Identity, characterId: string): Promise<{ items: readonly HeldItem[]; ordered: readonly HeldItem[] } | null> {
  const { loadQuestHoldings } = await import('./questHoldings');
  const holdings = await loadQuestHoldings({ campaignId, identity, isDm: false, records: [] });
  if (!holdings || ![...holdings.unread, ...holdings.holders.map(({ holder }) => holder)].includes(characterId)) return null;
  const others = holdings.holders.filter(({ holder }) => holder !== characterId);
  return { items: others.flatMap(({ items }) => items), ordered: others.flatMap(({ holder }) => holdings.ordered.get(holder) ?? []) };
}

export async function loadQuestProtection(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<QuestProtection> {
  const marks = questMarks((await loadQuestBook(campaignId, keys, identity)).quests);
  const counted = new Map<string, { at: number; items: ReturnType<typeof countOthers> }>();
  const others = (characterId: string) => {
    const before = counted.get(characterId);
    if (before && Date.now() - before.at < COUNT_MS) return before.items;
    const items = countOthers(campaignId, identity, characterId).catch((err: unknown) => {
      console.error('[quests] Counting the protected items failed:', err instanceof Error ? err.name : 'unknown');
      return null;
    });
    counted.set(characterId, { at: Date.now(), items });
    return items;
  };
  const lines = (ref: string) => marksOf(marks, { ref, quantity: 1 });
  const kept = ({ ref, items, count }: Leaving) => piecesOf(items, ref) - count;
  const short = (leaving: Leaving) => shortOf(lines(leaving.ref), kept(leaving));
  return {
    signs: (item) => signsOf(marksOf(marks, item)),
    short,
    asks: async (leaving, characterId) => {
      const alone = short(leaving);
      if (!alone || lines(leaving.ref).some(({ need }) => need === null)) return alone;
      const more = await others(characterId);
      if (!more) return alone;
      const elsewhere = piecesOf(more.items, leaving.ref) - (leaving.elsewhere ?? piecesOf(more.ordered, leaving.ref));
      return shortOf(lines(leaving.ref), kept(leaving) + Math.max(0, elsewhere));
    },
  };
}
