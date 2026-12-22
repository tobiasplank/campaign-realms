/**
 * Loot after an encounter (phase L4, plan section 13): the gear of defeated
 * opponents as SRD or campaign items, a random condition per item when item
 * conditions are on, and the Experience Points of their stat blocks.
 *
 * SRD 5.2.1 stat blocks list gear by name ("Leather Armor, Scimitar,
 * Shield"); names are matched against the item names in the reader's
 * language. Natural weapons are not gear and never appear. Encounters
 * (phase E2) send exact items and coins instead: planned loot, the gear of
 * the defeated and the loot generator (src/lib/encounters/lootGenerator.ts).
 */
import { ordinaryStages, type ConditionStage } from './conditions';
import { QUEST_ENDINGS, QUEST_LIMITS, type QuestEnding } from '../quests/quest';
import { clip, isObject, isUuid } from '../validate';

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
}

/** Booked only when the distribution is confirmed, so a cancelled wizard changes nothing */
export type LootBooking =
  | { kind: 'quest'; questId: string; parts: string[]; status?: QuestEnding | 'active'; endNote?: string }
  | { kind: 'shop'; shopId: string };

const BOOKING_STATUSES = [...QUEST_ENDINGS, 'active'] as const;

function parseBooking(value: unknown): LootBooking | undefined {
  if (!isObject(value)) return undefined;
  const booking = value;
  if (booking.kind === 'shop') return typeof booking.shopId === 'string' && isUuid(booking.shopId) ? { kind: 'shop', shopId: booking.shopId } : undefined;
  if (booking.kind !== 'quest' || typeof booking.questId !== 'string' || !isUuid(booking.questId)) return undefined;
  const parts = Array.isArray(booking.parts) ? booking.parts.filter((part): part is string => typeof part === 'string' && part.length > 0 && part.length <= 80).slice(0, 50) : [];
  if (parts.length === 0) return undefined;
  const status = BOOKING_STATUSES.find((entry) => entry === booking.status);
  const endNote = typeof booking.endNote === 'string' ? clip(booking.endNote, QUEST_LIMITS.endNote) : '';
  return { kind: 'quest', questId: booking.questId, parts, ...(status ? { status, ...(endNote ? { endNote } : {}) } : {}) };
}

export interface LootItem {
  ref: string;
  quantity: number;
  condition?: string;
}

const REF = /^(srd|campaign):[^\s]{1,200}$/;
const DENOMINATION = /^(?:[a-z0-9-]{1,40}:)?[a-z0-9_-]{1,40}$/;

function parseLootItems(value: unknown): LootItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((item): item is LootItem =>
      typeof item === 'object' && item !== null && typeof item.ref === 'string' && REF.test(item.ref) && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 10_000 && (item.condition === undefined || (typeof item.condition === 'string' && item.condition.length <= 40)),
    )
    .slice(0, 200)
    .map((item) => ({ ref: item.ref, quantity: item.quantity, ...(item.condition ? { condition: item.condition } : {}) }));
}

function parseLootCoins(value: unknown): Record<string, number> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const coins: Record<string, number> = {};
  for (const [id, amount] of Object.entries(value)) if (DENOMINATION.test(id) && Number.isInteger(amount) && (amount as number) > 0 && (amount as number) <= 100_000_000) coins[id] = amount as number;
  return Object.keys(coins).length > 0 ? coins : undefined;
}

const STORAGE_KEY = (campaignId: string) => `realm-loot:${campaignId}`;

/** Keeps the prefill for the distribution page of this tab (DM secret, never sent) */
export function storeLootPrefill(campaignId: string, prefill: LootPrefill): void {
  try {
    sessionStorage.setItem(STORAGE_KEY(campaignId), JSON.stringify(prefill));
  } catch {
    // Private mode without storage: the wizard opens empty
  }
}

/** Takes the prefill once (null when none or malformed) */
export function takeLootPrefill(campaignId: string): LootPrefill | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY(campaignId));
    sessionStorage.removeItem(STORAGE_KEY(campaignId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<LootPrefill>;
    if (value.v !== 1 || typeof value.title !== 'string' || !Array.isArray(value.characters) || !Number.isInteger(value.xp) || !Array.isArray(value.gear)) return null;
    return {
      v: 1,
      title: value.title.slice(0, 200),
      characters: value.characters.filter((id): id is string => typeof id === 'string').slice(0, 100),
      xp: Math.max(0, Math.min(1_000_000, value.xp ?? 0)),
      gear: value.gear.filter((line): line is string => typeof line === 'string').slice(0, 200),
      ...(parseLootItems(value.items) ? { items: parseLootItems(value.items) } : {}),
      ...(parseLootCoins(value.coins) ? { coins: parseLootCoins(value.coins) } : {}),
      ...(Array.isArray(value.trinkets) && value.trinkets.some((n) => Number.isInteger(n) && n >= 1 && n <= 100)
        ? { trinkets: value.trinkets.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 100).slice(0, 10) }
        : {}),
      ...(value.result === 'victory' || value.result === 'defeat' ? { result: value.result } : {}),
      ...(value.share === 'each' ? { share: 'each' as const } : {}),
      ...(parseBooking(value.booking) ? { booking: parseBooking(value.booking) } : {}),
    };
  } catch {
    return null;
  }
}

const normalize = (text: string) =>
  text
    .toLocaleLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Items named in a gear line: comma separated names, optionally with a
 * count in brackets ("Javelin (6)"); plurals match the singular name.
 */
export function matchGear(line: string, items: readonly { ref: string; label: string }[]): LootItem[] {
  const byName = new Map(items.map((item) => [normalize(item.label), item.ref]));
  const found = new Map<string, number>();
  for (const part of line.split(/[,;]| and | und /)) {
    const match = /^(.*?)(?:\s*\((\d{1,3})\))?$/.exec(part.trim());
    if (!match) continue;
    const name = normalize(match[1]);
    if (!name) continue;
    const ref = byName.get(name) ?? byName.get(name.replace(/s$/, '')) ?? byName.get(name.replace(/es$/, ''));
    if (!ref) continue;
    found.set(ref, (found.get(ref) ?? 0) + (match[2] ? Number(match[2]) : 1));
  }
  return [...found].map(([ref, quantity]) => ({ ref, quantity }));
}

/**
 * Random stage of loot: rarely like new, mostly worn (weights 1, 3, 4, 3, 1
 * spread over the stages); `worse` (armor of the defeated) moves one stage
 * down when possible.
 */
export function lootCondition(all: readonly ConditionStage[], random: () => number, worse = false): ConditionStage | null {
  // Crafted quality is a smith's work, never rolled
  const stages = ordinaryStages(all);
  if (stages.length === 0) return null;
  const weights = stages.map((_, index) => {
    const position = stages.length === 1 ? 0.5 : index / (stages.length - 1);
    return 1 + 3 * (1 - Math.abs(position - 0.5) * 2);
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = random() * total;
  let index = 0;
  for (; index < weights.length - 1; index++) {
    roll -= weights[index];
    if (roll < 0) break;
  }
  if (worse) index = Math.min(stages.length - 1, index + 1);
  return stages[index];
}

/** Lines of the same item and stage add up */
export function mergeLoot(items: readonly LootItem[]): LootItem[] {
  const lines = new Map<string, LootItem>();
  for (const item of items) {
    const key = `${item.ref}|${item.condition ?? ''}`;
    const current = lines.get(key);
    lines.set(key, { ...item, quantity: (current?.quantity ?? 0) + item.quantity });
  }
  return [...lines.values()];
}
