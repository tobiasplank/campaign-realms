/**
 * A new NPC (plan 20261229_plan_npc_like_characters.md, phase 3): name, role
 * and picture, on wish started from a commoner of the campaign's content.
 * Everything else is written on its page afterwards.
 */
import type { CampaignKeys } from '../campaign/keys';
import { loadCampaignLibrary } from '../campaignContent/library';
import { CharacterApiError, deletePortrait, uploadPortrait } from '../characters/client';
import type { Identity } from '../crypto/identity';
import { parseCharacterBuild, SECTION_VERSION, type CharacterStorySection } from '../rules/srd521/parse';
import { localize } from '../srd/content';
import { validateContentData, type CommonerGmData, type CommonerProfileData } from '../srd/schema';
import { compareLabels } from '../ui/collate';
import { createNpc, npcCard } from './saving';
import { readyCombat, type NpcCombatCopy } from './giveStore';

/** A commoner to start from; the NPC is an independent copy */
export interface NpcTemplate {
  id: string;
  name: string;
  role: string;
  appearance: string;
  /** Its stat block or class levels */
  combat: NpcCombatCopy | null;
}

export async function loadNpcTemplates(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string): Promise<NpcTemplate[]> {
  const { entries } = await loadCampaignLibrary(campaignId, keys, identity);
  return entries
    .filter((entry) => entry.kind === 'commoner' && entry.payload.data.part === 'profile')
    .map((entry) => {
      const data = entry.payload.data as unknown as CommonerProfileData;
      const gm = entries.find((other) => other.kind === 'commoner' && other.payload.data.part === 'gm' && (other.payload.data as unknown as CommonerGmData).profile === entry.id);
      const gmData = gm ? (gm.payload.data as unknown as CommonerGmData) : null;
      const build = gmData?.build ? parseCharacterBuild(gmData.build) : null;
      const combat: NpcCombatCopy | null =
        gm && gmData?.statBlock && validateContentData('monster', gmData.statBlock, []).length === 0
          ? { kind: 'statblock', ref: `campaign:${gm.id}`, name: entry.payload.name, data: gmData.statBlock }
          : build
            ? { kind: 'build', build }
            : null;
      return {
        id: entry.id,
        name: localize(entry.payload.name, lang),
        role: data.role ? localize(data.role, lang) : '',
        appearance: data.appearance ? localize(data.appearance, lang) : '',
        combat,
      };
    })
    .sort((a, b) => compareLabels(a.name, b.name, lang));
}

export interface NewNpc {
  name: string;
  role: string;
  picture: Blob | null;
  template: NpcTemplate | null;
}

/** Hidden from the members until it is revealed. `values` is false when the commoner's values could not be stored: the NPC exists without them */
export async function createNpcFrom({ name, role, picture, template }: NewNpc, campaignId: string, keys: CampaignKeys, identity: Identity): Promise<{ publicId: string; values: boolean }> {
  const combat = template?.combat ?? null;
  const store = combat && (await readyCombat(combat));
  const portrait = picture && (await uploadPortrait(picture, campaignId));
  const fields: CharacterStorySection['fields'] = { appearance: template?.appearance.trim() ?? '', personality: '', ideals: '', bonds: '', flaws: '', backstory: '', secrets: '' };
  const card = { ...npcCard(name.trim(), role.trim(), portrait), ...(combat?.kind === 'build' ? { level: combat.build.level } : {}) };
  let created: Awaited<ReturnType<typeof createNpc>>;
  try {
    created = await createNpc(campaignId, keys, identity, card, { version: SECTION_VERSION, fields }, false);
  } catch (err) {
    // Refused: the next try uploads it again. Without an answer the card may name it
    if (portrait && err instanceof CharacterApiError && err.status >= 400 && err.status < 500) void deletePortrait(portrait.path);
    throw err;
  }
  try {
    await store?.(campaignId, created.id, keys, identity);
    return { publicId: created.publicId, values: true };
  } catch (err) {
    console.error('[npcs] Copying the values failed:', err instanceof Error ? err.name : 'unknown');
    return { publicId: created.publicId, values: false };
  }
}
