/**
 * What the distribution page opens with after a fight, a quest or an emptied
 * shop (phase L4; split from loot.ts): pages that only hand it over need
 * none of the parsers in lootPrefillRead.ts.
 */
import type { QuestEnding } from '../quests/quest';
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
  /** The ended fight this is the loot of */
  fight?: LootFight;
}

/** Whose loot is handed out, and the latest distribution the DM knew of when they began (null: none yet) */
export interface LootFight {
  id: string;
  known: string | null;
}

/** A distribution on its way: its id and what it hands out, as text */
export interface Sending {
  id: string;
  plan: string;
}

/**
 * The same plan goes out again under its id, so an answer that got lost never
 * hands the loot out twice; a changed plan is another distribution.
 */
export const sendingOf = (last: Sending | null, plan: string, newId: () => string): Sending => (last?.plan === plan ? last : { id: newId(), plan });

/** Booked only when the distribution is confirmed, so a cancelled wizard changes nothing */
export type LootBooking =
  | { kind: 'quest'; questId: string; parts: string[]; status?: QuestEnding | 'active'; endNote?: string }
  | { kind: 'shop'; shopId: string };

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
