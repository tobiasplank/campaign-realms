/**
 * Stat blocks an NPC can start from (plan 20261211_plan_phaseP2e_npcs, phase
 * P2f): SRD monsters the campaign keeps, its own creatures, the stat blocks
 * of its commoners and of other NPCs. The stat block editor and the
 * assistant offer the same ones; the NPC gets an independent copy.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { CampaignLibrary } from '../campaignContent/library';
import { isOwnDisabled, srdKey } from '../campaignContent/resolve';
import { loadStatBlock, type MonsterIndexEntry } from '../companions/creatures';
import type { Identity } from '../crypto/identity';
import type { PortraitRef } from '../rules/srd521/parse';
import { localize } from '../srd/content';
import type { SrdImage } from '../srd/overrides';
import { validateContentData, type CommonerGmData, type MonsterData } from '../srd/schema';
import { withoutUses } from './blockUses';
import { openNpcSection, openNpcSectionWith } from './client';
import { copyOf, givenValues, linkedValues, type GivenValues, type StatBlockCopy } from './given';
import { loadNpcBase } from './secretStore';
import { parseNpcStatBlockSheet, type StatBlockSource } from './statBlock';
import type { NpcListResponse, NpcRecord } from './wire';

/** What stands before its name: an NPC's portrait, else the picture of an SRD entry, else what stands for the creature type */
export interface CandidatePicture {
  portrait?: PortraitRef | null;
  srd?: SrdImage;
  creatureType: string | null;
}

/** A stat block an NPC can copy */
export interface Candidate {
  key: string;
  source: Exclude<StatBlockSource, 'new'>;
  label: string;
  /** Every name the search matches */
  names: string[];
  challengeRating: number | null;
  picture: CandidatePicture;
  /** Null when it can't be read; its attacks are linked with their items */
  load: () => Promise<StatBlockCopy | null>;
}

export const validMonster = (data: unknown): data is MonsterData => validateContentData('monster', data, []).length === 0;

/** Stat blocks of the campaign: own creatures, commoner stat blocks and other NPCs than `record` */
export async function campaignCandidates(record: Pick<NpcRecord, 'id'> | null, list: NpcListResponse, library: CampaignLibrary, keys: CampaignKeys, identity: Identity, lang: string): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  const byId = new Map(library.entries.map((entry) => [entry.id, entry]));
  for (const entry of library.entries) {
    // The DM part of a commoner follows its profile
    const shown = entry.payload.data.part === 'gm' && typeof entry.payload.data.profile === 'string' ? entry.payload.data.profile : entry.id;
    if (isOwnDisabled(library.ruleset.manifest, shown)) continue;
    if (entry.kind === 'creature' && validMonster(entry.payload.data)) {
      const data = entry.payload.data;
      candidates.push({
        key: `creature:${entry.id}`,
        source: 'creature',
        label: localize(entry.payload.name, lang),
        names: Object.values(entry.payload.name),
        challengeRating: data.challengeRating,
        picture: { creatureType: data.creatureType },
        load: () => copyOf(`campaign:${entry.id}`, entry.payload.name, data),
      });
    }
    if (entry.kind === 'commoner' && entry.payload.data.part === 'gm') {
      const data = entry.payload.data as unknown as CommonerGmData;
      const statBlock = data.statBlock;
      if (!statBlock || !validMonster(statBlock)) continue;
      const name = byId.get(data.profile)?.payload.name ?? entry.payload.name;
      candidates.push({
        key: `commoner:${entry.id}`,
        source: 'commoner',
        label: localize(name, lang),
        names: Object.values(name),
        challengeRating: statBlock.challengeRating,
        picture: { creatureType: statBlock.creatureType },
        load: () => copyOf(`campaign:${entry.id}`, name, statBlock),
      });
    }
  }
  const others = list.records.filter((other) => other.id !== record?.id && other.settings.combat === 'statblock' && other.sections.sheet);
  const opened = await Promise.all(
    others.map(async (other) => {
      const [card, sheet] = await Promise.all([
        openNpcSection(other, 'card', list, keys, identity).catch(() => null),
        openNpcSectionWith(other, 'sheet', parseNpcStatBlockSheet, list, keys, identity).catch(() => null),
      ]);
      return sheet?.ok ? { id: other.id, campaignId: other.campaignId, npc: card?.ok ? card.value.name : '', portrait: card?.ok ? card.value.portrait : null, sheet: sheet.value } : null;
    }),
  );
  for (const entry of opened) {
    if (!entry) continue;
    const { sheet } = entry;
    const blockName = localize(sheet.name, lang);
    candidates.push({
      key: `npc:${entry.id}`,
      source: 'npc',
      label: entry.npc ? `${entry.npc} (${blockName})` : blockName,
      names: [entry.npc, ...Object.values(sheet.name)].filter(Boolean),
      challengeRating: sheet.statBlock.challengeRating,
      picture: { portrait: entry.portrait, creatureType: sheet.statBlock.creatureType },
      load: async () => {
        // What a DM linked or took away at the other NPC stays so
        const own = withoutUses(sheet.statBlock);
        const values = sheet.assigned ? { data: own } : await linkedValues(null, own);
        // Without it the copy is complete, only its creature stays unknown
        const base = await loadNpcBase(entry.campaignId, entry.id, keys, identity).catch((err: unknown) => {
          console.error('[npc] Reading the creature failed:', err instanceof Error ? err.name : 'unknown');
          return null;
        });
        return { name: sheet.name, ...values, origin: base && base.assigned === sheet.assigned ? { ref: base.ref, ...(base.print ? { print: base.print } : {}) } : null };
      },
    });
  }
  return candidates;
}

/** SRD monsters the campaign keeps */
export function srdCandidates(index: readonly MonsterIndexEntry[], library: CampaignLibrary, lang: string): Candidate[] {
  const excluded = new Set(library.ruleset.manifest.excluded);
  return index
    .filter((entry) => !excluded.has(srdKey('monster', entry.slug)))
    .map((entry) => ({
      key: `srd:${entry.slug}`,
      source: 'srd' as const,
      label: localize(entry.name, lang),
      names: Object.values(entry.name),
      challengeRating: entry.challengeRating,
      picture: { ...(entry.image ? { srd: entry.image } : {}), creatureType: entry.creatureType },
      load: async () => {
        const block = await loadStatBlock(entry.slug);
        return block ? copyOf(`srd:${entry.slug}`, block.name, block.data) : null;
      },
    }));
}

/** The unchanged copy of a stat block an NPC gets, and what it was copied from; `assigned` is a new random id */
export async function copiedStatBlock(candidate: Candidate, assigned: string): Promise<GivenValues | null> {
  const copy = await candidate.load();
  return copy && givenValues(copy, candidate.source, assigned);
}
