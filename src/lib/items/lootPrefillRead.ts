/** Reads what a page of the same tab handed to the distribution page (lootPrefill.ts; phase L4), strictly */
import { INVENTORY_LIMITS } from '../campaign/inventory';
import { QUEST_ENDINGS, QUEST_LIMITS } from '../quests/quest';
import { QUEST_ITEM_LIMITS, type HandOverLine } from '../quests/questItems';
import { SHOP_LIMITS } from '../shops/limits';
import { parseContentRef } from '../srd/content';
import { clip, isInt, isObject, isUuid, objectWith } from '../validate';
import type { LootItem } from './loot';
import { lootPrefillKey, type LootBooking, type LootFight, type LootNpcs, type LootPrefill } from './lootPrefill';

const BOOKING_STATUSES = [...QUEST_ENDINGS, 'active'] as const;

function parseHandOver(value: unknown): HandOverLine[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, QUEST_ITEM_LIMITS.items).flatMap((entry) => {
    const line = objectWith(entry, ['ref', 'need', 'reason']);
    return line && parseContentRef(line.ref) && isInt(line.need, 1, QUEST_ITEM_LIMITS.need) && typeof line.reason === 'string' ? [{ ref: String(line.ref), need: line.need, reason: clip(line.reason, INVENTORY_LIMITS.reason) }] : [];
  });
}

function parseBooking(value: unknown): LootBooking | undefined {
  if (!isObject(value)) return undefined;
  const booking = value;
  if (booking.kind === 'shop') {
    if (typeof booking.shopId !== 'string' || !isUuid(booking.shopId)) return undefined;
    const papers = Array.isArray(booking.papers) ? [...new Set(booking.papers.filter((id): id is string => typeof id === 'string' && isUuid(id)))].slice(0, SHOP_LIMITS.papers) : [];
    return { kind: 'shop', shopId: booking.shopId, ...(papers.length > 0 ? { papers } : {}), ...(booking.papersOnly === true ? { papersOnly: true } : {}) };
  }
  if (booking.kind !== 'quest' || typeof booking.questId !== 'string' || !isUuid(booking.questId)) return undefined;
  const parts = Array.isArray(booking.parts) ? booking.parts.filter((part): part is string => typeof part === 'string' && part.length > 0 && part.length <= 80).slice(0, 50) : [];
  if (parts.length === 0) return undefined;
  const status = BOOKING_STATUSES.find((entry) => entry === booking.status);
  const endNote = typeof booking.endNote === 'string' ? clip(booking.endNote, QUEST_LIMITS.endNote) : '';
  const handOver = parseHandOver(booking.handOver);
  return { kind: 'quest', questId: booking.questId, parts, ...(status ? { status, ...(endNote ? { endNote } : {}) } : {}), ...(handOver.length > 0 ? { handOver } : {}) };
}

function parseFight(value: unknown): LootFight | undefined {
  const fight = objectWith(value, ['id', 'known']);
  return fight && isUuid(fight.id) && (fight.known === null || isUuid(fight.known)) ? { id: fight.id, known: fight.known } : undefined;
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

function parseNpcs(value: unknown): LootNpcs | undefined {
  const npcs = objectWith(value, ['ids', 'planned']);
  const planned = objectWith(npcs?.planned, ['items', 'coins']);
  if (!npcs || !planned || !Array.isArray(npcs.ids)) return undefined;
  const ids = [...new Set(npcs.ids.filter(isUuid))].slice(0, 100);
  return ids.length > 0 ? { ids, planned: { items: parseLootItems(planned.items) ?? [], coins: parseLootCoins(planned.coins) ?? {} } } : undefined;
}

/** Takes the prefill once (null when none or malformed) */
export function takeLootPrefill(campaignId: string): LootPrefill | null {
  try {
    const raw = sessionStorage.getItem(lootPrefillKey(campaignId));
    sessionStorage.removeItem(lootPrefillKey(campaignId));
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
      ...(parseNpcs(value.npcs) ? { npcs: parseNpcs(value.npcs) } : {}),
      ...(parseFight(value.fight) ? { fight: parseFight(value.fight) } : {}),
      ...(value.stillOffered === true ? { stillOffered: true as const } : {}),
    };
  } catch {
    return null;
  }
}
