/**
 * What an NPC carries by its stat block, in its inventory (plan
 * 20261229_plan_npc_like_characters.md, section 4). New values bring their
 * items along by themselves while the NPC has none yet; everywhere else a DM
 * is offered to add what is missing, because items may have been handed out in
 * play. The ledger entry has an id made from the NPC and its values, so a
 * second window or a second DM adds nothing twice.
 */
import { applyInventoryChanges, type CountedChange, type ItemChange } from '../campaign/inventory';
import type { CurrencyBook } from '../campaign/currency';
import { bytesToHex, toBufferSource, utf8ToBytes } from '../crypto/encoding';
import { itemWords } from '../encounters/germanGear';
import type { Equipped } from '../play/equipment';
import type { CharacterPlayState } from '../play/state';
import type { RulesContent } from '../rules/srd521/content';
import type { MonsterData, MonsterSection } from '../srd/schema';
import { creatureGear, gearRef, type AttackLink } from './creatureGear';

export interface BlockGear {
  items: ItemChange[];
  /** Where they are worn and held while nobody has changed that */
  equipped: Equipped;
  /** Which item each attack needs, also in values from before the links were stored */
  attacks: readonly AttackLink[];
}

const SRD_ITEM = 'srd:item:';

/** Items the campaign doesn't have are left out: nobody could look at them */
export function blockGear(data: MonsterData, content: RulesContent): BlockGear {
  const words = itemWords(content.list('item').map(({ ref, name }) => ({ name, ...(ref.startsWith(SRD_ITEM) ? { slug: ref.slice(SRD_ITEM.length) } : {}) })));
  const itemOf = (ref: string) => content.get('item', ref)?.data ?? null;
  const { items, attacks } = creatureGear(null, data, itemOf, words);
  const carried = items.filter(({ ref }) => itemOf(ref));
  const lines = new Map<string, number>(carried.map(({ ref, quantity }) => [ref, quantity]));
  // An attack may name an item its Gear line leaves out
  for (const { item } of attacks) if (item && itemOf(gearRef(item)) && !lines.has(gearRef(item))) lines.set(gearRef(item), 1);
  return {
    items: [...lines].map(([ref, quantity]) => ({ ref, quantity })),
    equipped: Object.fromEntries(carried.flatMap(({ ref, slot }) => (slot ? [[slot, { ref }]] : []))),
    attacks,
  };
}

/** What of it the NPC doesn't hold */
export function missingGear(items: readonly ItemChange[], changes: readonly CountedChange[], book: CurrencyBook): ItemChange[] {
  const held = new Map<string, number>();
  for (const line of applyInventoryChanges({ items: [], coins: 0 }, changes, book).items) if ('ref' in line) held.set(line.ref, (held.get(line.ref) ?? 0) + line.quantity);
  return items.flatMap((line) => {
    const quantity = 'ref' in line ? line.quantity - (held.get(line.ref) ?? 0) : 0;
    return quantity > 0 ? [{ ...line, quantity }] : [];
  });
}

/** Items that were in the inventory once and are gone: an attack made with one is marked. What nobody ever put there is not missing, the gear offer speaks of it */
export function goneItems(changes: readonly CountedChange[], book: CurrencyBook): ReadonlySet<string> {
  const held = new Set(applyInventoryChanges({ items: [], coins: 0 }, changes, book).items.flatMap((line) => ('ref' in line ? [line.ref] : [])));
  const came = changes.flatMap(({ items }) => items.flatMap((line) => ('ref' in line && items.reduce((sum, other) => sum + ('ref' in other && other.ref === line.ref ? other.quantity : 0), 0) > 0 ? [line.ref] : [])));
  return new Set(came.filter((ref) => !held.has(ref)));
}

/** Those attacks, by `entryKey` */
export const attacksWithout = (attacks: readonly AttackLink[], gone: ReadonlySet<string>): ReadonlySet<string> =>
  new Set(attacks.flatMap(({ section, index, item }) => (item && gone.has(gearRef(item)) ? [entryKey(section, index)] : [])));

/** An entry of a stat block: names may repeat */
export const entryKey = (section: MonsterSection, index: number) => `${section}:${index}`;

/** Gear a DM doesn't want: it comes and goes in one entry under the id of these values, so nobody is asked about them again */
export const declinedGear = (missing: readonly ItemChange[]): ItemChange[] => [...missing, ...missing.map((line) => ({ ...line, quantity: -line.quantity }))];

/** The same for every window and DM; `assigned` as in the sheet, null for values from before it */
export async function gearChangeId(npcId: string, assigned: string | null): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', toBufferSource(utf8ToBytes(`npc-gear|${npcId.toLowerCase()}|${assigned?.toLowerCase() ?? ''}`)))).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export interface KnownGear {
  npcId: string;
  assigned: string | null;
  id: string;
}

/** The id once it belongs to these values: new values may arrive while the page still holds the id of the old ones */
export const idOfGear = (known: KnownGear | null, npcId: string, assigned: string | null): string | null => (known?.npcId === npcId && known.assigned === assigned ? known.id : null);

/** What the stat block wears is only shown until somebody changes it, so a change of something else (notes) doesn't store it */
export function withoutAssumed(before: CharacterPlayState, after: CharacterPlayState, assumed: Equipped): CharacterPlayState {
  if (before.equipped || !after.equipped || !sameEquipped(after.equipped, assumed)) return after;
  const { equipped: _assumed, ...rest } = after;
  return rest;
}

const sameEquipped = (a: Equipped, b: Equipped): boolean => {
  const slots = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Equipped>;
  return [...slots].every((slot) => a[slot]?.ref === b[slot]?.ref && a[slot]?.condition === b[slot]?.condition);
};

export type GearStep = 'done' | 'fill' | 'offer';

/** `fill`: new values of an NPC that never had anything */
export function gearStep(assigned: string | null, changeId: string, missing: readonly ItemChange[], ledger: { changes: readonly CountedChange[]; unreadable: number }): GearStep {
  // An entry nobody can read may be the one that brought them
  if (missing.length === 0 || ledger.unreadable > 0 || ledger.changes.some(({ id }) => id === changeId)) return 'done';
  return assigned && ledger.changes.length === 0 ? 'fill' : 'offer';
}
