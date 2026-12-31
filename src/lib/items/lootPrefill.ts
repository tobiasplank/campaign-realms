/**
 * What the distribution page opens with after a fight, a quest or an emptied
 * shop (phase L4; split from loot.ts): pages that only hand it over need
 * none of the parsers in lootPrefillRead.ts.
 */
import type { QuestEnding } from '../quests/quest';
import type { HandOverLine } from '../quests/questItems';
import type { LootItem } from './loot';

/** What the wizard opens with after an encounter */
export interface LootPrefill {
  v: 1;
  /** Title of the encounter, as the reason of the distribution */
  title: string;
  /** Player characters who took part */
  characters: string[];
  /** XP of the defeated opponents (stat blocks) */
  xp: number;
  /** Gear lines of each defeated opponent, as printed in the reader's language */
  gear: string[];
  /** Exact items (quest rewards, phase Q), with their condition stage */
  items?: LootItem[];
  /** Coins by coin key `<currencyId>:<coinId>`, or standard coin id from older tabs (quest rewards) */
  coins?: Record<string, number>;
  /** 'each': every character gets XP, coins and items in full (per-person quest rewards) */
  share?: 'each';
  /** Numbers on the SRD Trinkets table found in the fight (phase E6) */
  trinkets?: number[];
  /** How the fight ended; a defeat hands over XP only (phase E6) */
  result?: 'victory' | 'defeat';
  /** What the confirmed distribution books afterwards (audit WP-14): quest parts paid, or the shop emptied */
  booking?: LootBooking;
  /** Defeated NPCs with an inventory, whose things belong to the loot */
  npcs?: LootNpcs;
  /** The ended fight this is the loot of */
  fight?: LootFight;
  /** Nobody settled it yet and the past fights go on offering it, so a cancelled distribution loses nothing */
  stillOffered?: true;
}

/**
 * The NPCs, and what of the loot the DM entered: what they hold of it comes only once.
 * The distribution page reads their inventories itself (npcLoot.ts)
 */
export interface LootNpcs {
  ids: string[];
  planned: { items: LootItem[]; coins: Record<string, number> };
}

/** Whose loot is handed out, and the latest distribution the DM knew of when they began (null: none yet) */
export interface LootFight {
  id: string;
  known: string | null;
}

/** The distribution of a fight whose reward can't be worked out any more: who took part, for the DM to fill in; it settles the fight all the same */
export function lootByHand(fight: LootFight, report: { title: string; fighters: readonly { kind: string; characterId?: string }[] } | undefined): LootPrefill {
  const characters = [...new Set((report?.fighters ?? []).flatMap((item) => (item.kind === 'pc' && item.characterId ? [item.characterId] : [])))];
  return { v: 1, title: report?.title ?? '', characters, xp: 0, gear: [], fight, ...(fight.known === null ? { stillOffered: true as const } : {}) };
}

/** The quest has ended, but its items are still where they were */
export class ItemsKeptError extends Error {}

/** Booked only when the distribution is confirmed, so a cancelled wizard changes nothing */
export type LootBooking =
  /** `handOver`: items of the quest that leave the inventories once it has ended */
  | { kind: 'quest'; questId: string; parts: string[]; status?: QuestEnding | 'active'; endNote?: string; handOver?: HandOverLine[] }
  /** `papers`: ids on the shelf, handed out one by one; `papersOnly`: there is nothing else, so the shop isn't emptied */
  | { kind: 'shop'; shopId: string; papers?: string[]; papersOnly?: true };

/**
 * What a confirmed distribution books at its source. Taking something away
 * hands out no loot, so the shop keeps its goods and the quest its rewards.
 */
export const sourceToBook = (loot: Pick<LootPrefill, 'booking'> | null, direction: 'give' | 'take'): LootBooking | null => (direction === 'give' ? (loot?.booking ?? null) : null);

/** Where the tab keeps the prefill of a campaign */
export const lootPrefillKey = (campaignId: string) => `realm-loot:${campaignId}`;

/** Keeps the prefill for the distribution page of this tab (DM secret, never sent) */
export function storeLootPrefill(campaignId: string, prefill: LootPrefill): void {
  try {
    sessionStorage.setItem(lootPrefillKey(campaignId), JSON.stringify(prefill));
  } catch {
    // Private mode without storage: the wizard opens empty
  }
}
