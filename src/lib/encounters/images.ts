/**
 * Pictures of monsters and NPCs for a running encounter (plan
 * 20261215_plan_encounter_gui.md, G1). The DM's browser resolves them when it
 * builds the join events: SRD monsters through their SRD picture (avatar
 * crop), NPCs through their card portrait while the NPC is revealed to the
 * players. SRD monsters without a picture and campaign creatures show the
 * painted fog picture of their creature type (plan 20261220, phase 8).
 * Player characters never get one here; their card shows them.
 */
import { monsterArt } from '../art';
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { fetchNpcs, openNpcSection } from '../npcs/client';
import type { PortraitRef } from '../rules/srd521/parse';
import type { SrdImage } from '../srd/overrides';
import { CREATURE_TYPES, type CreatureType } from '../srd/schema';
import type { CombatantImage } from './events';
import type { PreparedParticipant } from './prepared';
import { sourceKey } from './sources';

/** The encounter picture of an SRD entry's image: its path and the avatar crop */
export const srdCombatantImage = (image: SrdImage | null | undefined): CombatantImage | null =>
  image ? { srd: image.path, ...(image.crops?.avatar ? { crop: image.crops.avatar } : {}) } : null;

export interface ImageLoaders {
  srdImage: (slug: string) => Promise<SrdImage | null>;
  /** Portraits of revealed NPCs by NPC id */
  npcPortraits: () => Promise<ReadonlyMap<string, PortraitRef>>;
  /** Creature type of an SRD monster (`srd`) or campaign creature (`creature`) */
  creatureType: (source: 'srd' | 'creature', ref: string) => Promise<string | null>;
}

/** Pictures by `source:ref` for the participants; a failed lookup leaves a participant without one */
export async function loadCombatantImages(participants: readonly PreparedParticipant[], loaders: ImageLoaders): Promise<Map<string, CombatantImage>> {
  const images = new Map<string, CombatantImage>();
  const slugs = [...new Set(participants.filter((item) => item.source === 'srd').map((item) => item.ref))];
  const wantsNpcs = participants.some((item) => item.source === 'npc');
  const [srd, npcs] = await Promise.all([
    Promise.all(slugs.map(async (slug) => [slug, await loaders.srdImage(slug).catch(() => null)] as const)),
    wantsNpcs ? loaders.npcPortraits().catch(() => new Map<string, PortraitRef>()) : Promise.resolve(new Map<string, PortraitRef>()),
  ]);
  for (const [slug, image] of srd) {
    const picture = srdCombatantImage(image);
    if (picture) images.set(sourceKey('srd', slug), picture);
  }
  for (const item of participants) {
    const portrait = item.source === 'npc' ? npcs.get(item.ref) : undefined;
    if (portrait) images.set(sourceKey('npc', item.ref), { portrait });
  }
  // Creatures without a picture of their own show their type's fog picture
  const types = await loadCreatureTypes(
    participants.filter((item) => !images.has(sourceKey(item.source, item.ref))),
    loaders.creatureType,
  );
  for (const [key, type] of types) {
    const art = monsterArt(type);
    if (art) images.set(key, { art });
  }
  return images;
}

/** Creature types by `source:ref` of the SRD monsters and campaign creatures among the participants, each asked once; failed or unknown lookups are left out */
export async function loadCreatureTypes(participants: readonly PreparedParticipant[], creatureType: ImageLoaders['creatureType']): Promise<Map<string, CreatureType>> {
  const asked = new Map<string, { source: 'srd' | 'creature'; ref: string }>();
  for (const item of participants) if (item.source === 'srd' || item.source === 'creature') asked.set(sourceKey(item.source, item.ref), { source: item.source, ref: item.ref });
  const found = await Promise.all([...asked].map(async ([key, item]) => [key, await creatureType(item.source, item.ref).catch(() => null)] as const));
  return new Map(found.flatMap(([key, type]): [string, CreatureType][] => (isCreatureType(type) ? [[key, type]] : [])));
}

const isCreatureType = (value: unknown): value is CreatureType => (CREATURE_TYPES as readonly unknown[]).includes(value);

/** Card portraits of the campaign's NPCs that players may see (revealed) */
export async function loadNpcPortraits(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, PortraitRef>> {
  const list = await fetchNpcs(campaignId);
  const entries = await Promise.all(
    list.records
      .filter((record) => record.settings.revealed)
      .map(async (record): Promise<[string, PortraitRef] | null> => {
        const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
        return card?.ok && card.value.portrait ? [record.id, card.value.portrait] : null;
      }),
  );
  return new Map(entries.filter((entry): entry is [string, PortraitRef] => entry !== null));
}
