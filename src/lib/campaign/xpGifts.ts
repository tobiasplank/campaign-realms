/**
 * XP gifts of homebrew grants (plan
 * documentation/20261215_plan_homebrew_mechanics_and_reserve.md, phase M6):
 * a DM browser adds the experience points an approved build owes to the
 * advancement ledger, once per character, gift and level (`addXpGift`).
 * Coins and items of gifts go through the inventory ledger instead
 * (`useGiftBooking`, `processTransferChecks`). Campaigns without XP gifts in
 * their content are left alone without opening any sheet.
 */
import type { Identity } from '../crypto/identity';
import { fetchCampaignRecords } from '../characters/client';
import { loadCampaignContext } from '../characters/campaignContext';
import { xpForLevel } from '../rules/srd521/advancement';
import { giftId } from '../rules/srd521/gifts';
import { localize } from '../srd/content';
import { loadWizardSources } from '../srd/wizardSources';
import { clip, isObject } from '../validate';
import { ADVANCEMENT_LIMITS, addXpGift, type AdvancementLedger } from './advancements';
import { loadLedger, updateLedger } from './advancementStore';
import type { CampaignKeys } from './keys';
import { loadCharacterBases, type CharacterBase } from './startingEquipment';

/** Whether stored content data holds a gift grant with experience points, at any depth (species options, choices) */
export function holdsXpGift(value: unknown, depth = 0): boolean {
  if (depth > 12) return false;
  if (Array.isArray(value)) return value.some((item) => holdsXpGift(item, depth + 1));
  if (!isObject(value)) return false;
  if (value.type === 'gift' && typeof value.xp === 'number' && value.xp > 0) return true;
  return Object.values(value).some((item) => holdsXpGift(item, depth + 1));
}

export interface XpGiftEntry {
  characterId: string;
  giftId: string;
  amount: number;
  reason: string;
  /** XP of the character's level before its first ledger entry */
  startXp: number;
}

/** XP gifts approved builds owe that the ledger hasn't booked yet */
export function dueXpGifts(ledger: AdvancementLedger, bases: ReadonlyMap<string, CharacterBase>, lang: string): XpGiftEntry[] {
  const due: XpGiftEntry[] = [];
  for (const [characterId, base] of bases) {
    const booked = new Set(ledger.gifts?.[characterId] ?? []);
    for (const gift of base.gifts ?? []) {
      const id = giftId(gift.key, gift.level);
      if (gift.xp > 0 && !booked.has(id)) due.push({ characterId, giftId: id, amount: gift.xp, reason: clip(localize(gift.name, lang, ['en']), ADVANCEMENT_LIMITS.reason), startXp: xpForLevel(base.level) });
    }
  }
  return due;
}

/** Books due XP gifts in one ledger save; returns how many were added */
export async function processXpGifts(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  { lang, newId, now }: { lang: string; newId: () => string; now: () => string },
): Promise<number> {
  if (!keys.dmKeypair) return 0;
  const context = await loadCampaignContext(campaignId, keys, identity);
  if (!context.library.entries.some((entry) => holdsXpGift(entry.payload))) return 0;
  const [ledger, records, sources] = await Promise.all([loadLedger(campaignId, keys, identity), fetchCampaignRecords(campaignId), loadWizardSources()]);
  if (ledger.unreadable) return 0;
  const complete = records.filter((record) => record.status === 'complete' && !record.handoverPending);
  const bases = await loadCharacterBases(campaignId, complete, keys, identity, sources, context);
  const due = dueXpGifts(ledger.ledger, bases, lang);
  if (due.length === 0) return 0;
  const entries = due.map((gift) => ({ gift, entry: { id: newId(), at: now(), by: identity.userId, kind: 'xp' as const, characters: [gift.characterId], amount: gift.amount, reason: gift.reason } }));
  await updateLedger(campaignId, keys, identity, ledger, (current) =>
    entries.reduce((next, { gift, entry }) => addXpGift(next, gift.characterId, gift.giftId, entry, () => gift.startXp), current),
  );
  return due.length;
}
