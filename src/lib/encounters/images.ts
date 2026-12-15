/**
 * Pictures of monsters and NPCs for a running encounter (plan
 * 20261215_plan_encounter_gui.md, G1). The DM's browser resolves them when it
 * builds the join events: SRD monsters through their SRD picture (avatar
 * crop), NPCs through their card portrait while the NPC is revealed to the
 * players. Campaign creatures have no pictures yet (pictures plan, I3).
 * Player characters never get one here; their card shows them.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { fetchNpcs, openNpcSection } from '../npcs/client';
import type { PortraitRef } from '../rules/srd521/parse';
import type { SrdImage } from '../srd/overrides';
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
  return images;
}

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
