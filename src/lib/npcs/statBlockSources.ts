/**
 * Stat blocks an NPC can start from (plan 20261211_plan_phaseP2e_npcs, phase
 * P2f): SRD monsters the campaign keeps, its own creatures, the stat blocks
 * of its commoners and of other NPCs. The stat block editor and the
 * assistant offer the same ones; the NPC gets an independent copy.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { CampaignLibrary } from '../campaignContent/library';
import { srdKey } from '../campaignContent/resolve';
import { loadStatBlock, type MonsterIndexEntry } from '../companions/creatures';
import type { Identity } from '../crypto/identity';
import { localize, type LocalizedText } from '../srd/content';
import { validateContentData, type CommonerGmData, type MonsterData } from '../srd/schema';
import { openNpcSection, openNpcSectionWith } from './client';
import { npcStatBlockSheet, parseNpcStatBlockSheet, type NpcStatBlockSheet, type StatBlockSource } from './statBlock';
import type { NpcListResponse, NpcRecord } from './wire';

/** A stat block an NPC can copy */
export interface Candidate {
  key: string;
  source: Exclude<StatBlockSource, 'new'>;
  label: string;
  /** Every name the search matches */
  names: string[];
  challengeRating: number | null;
  load: () => Promise<{ name: LocalizedText; data: MonsterData } | null>;
}

const validMonster = (data: unknown): data is MonsterData => validateContentData('monster', data, []).length === 0;

/** Stat blocks of the campaign: own creatures, commoner stat blocks and other NPCs than `record` */
export async function campaignCandidates(record: Pick<NpcRecord, 'id'> | null, list: NpcListResponse, library: CampaignLibrary, keys: CampaignKeys, identity: Identity, lang: string): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  const byId = new Map(library.entries.map((entry) => [entry.id, entry]));
  for (const entry of library.entries) {
    if (entry.kind === 'creature' && validMonster(entry.payload.data)) {
      const data = entry.payload.data;
      candidates.push({
        key: `creature:${entry.id}`,
        source: 'creature',
        label: localize(entry.payload.name, lang),
        names: Object.values(entry.payload.name),
        challengeRating: data.challengeRating,
        load: async () => ({ name: entry.payload.name, data }),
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
        load: async () => ({ name, data: statBlock }),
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
      return sheet?.ok ? { id: other.id, npc: card?.ok ? card.value.name : '', sheet: sheet.value } : null;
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
      load: async () => ({ name: sheet.name, data: sheet.statBlock }),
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
      load: async () => {
        const block = await loadStatBlock(entry.slug);
        return block ? { name: block.name, data: block.data } : null;
      },
    }));
}

/** The unchanged copy of a stat block an NPC gets; `candidate.key` names the original, of which only the kind (`source`) is stored */
export async function copiedStatBlock(candidate: Candidate): Promise<NpcStatBlockSheet | null> {
  const block = await candidate.load();
  return block && npcStatBlockSheet(block.name, block.data, candidate.source);
}
