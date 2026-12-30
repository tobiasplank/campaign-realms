/**
 * Stores the values an NPC is given (given.ts): the sheet first, then for DM
 * roles what it was copied from. Without the second the NPC is complete, only
 * nobody knows its creature; the id in the sheet keeps an older note from
 * counting for the new values.
 */
import type { CampaignKeys } from '../campaign/keys';
import { CharacterApiError, type SectionHandle } from '../characters/client';
import type { Identity } from '../crypto/identity';
import { SECTION_VERSION } from '../rules/srd521/parse';
import type { CharacterBuild } from '../rules/srd521/types';
import type { LocalizedText } from '../srd/content';
import type { MonsterData } from '../srd/schema';
import { fetchNpcs } from './client';
import { saveNpcSheet, saveNpcStatBlock } from './saving';
import { copyOf, givenValues, type GivenValues } from './given';
import { saveNpcBase } from './secretStore';
import type { NpcListResponse, NpcRecord } from './wire';

/** `current` and `freshState` as in `saveNpcStatBlock` */
export async function giveNpcValues(
  record: NpcRecord,
  { sheet, base }: GivenValues,
  current: { handle: SectionHandle } | null,
  freshState: boolean,
  list: NpcListResponse,
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  await saveNpcStatBlock(record, sheet, current, freshState, list, keys, identity);
  await saveNpcBase(record.campaignId, record.id, base, keys, identity).catch((err: unknown) => console.error('[npc] Noting the creature failed:', err instanceof Error ? err.name : 'unknown'));
}

/** Combat values a new NPC copies from a commoner; `ref` names the row they stand in */
export type NpcCombatCopy = { kind: 'statblock'; ref: string; name: LocalizedText; data: MonsterData } | { kind: 'build'; build: CharacterBuild };

/**
 * Makes a commoner's stat block or class levels ready for a new NPC (an
 * independent copy). Runs before `createNpc`, so nothing is created when it
 * fails; the answer stores them once the NPC exists.
 */
export async function readyCombat(combat: NpcCombatCopy): Promise<(campaignId: string, npcId: string, keys: CampaignKeys, identity: Identity) => Promise<void>> {
  const given = combat.kind === 'statblock' ? givenValues(await copyOf(combat.ref, combat.name, combat.data), 'commoner', crypto.randomUUID()) : null;
  return async (campaignId, npcId, keys, identity) => {
    const list = await fetchNpcs(campaignId);
    const record = list.records.find((entry) => entry.id === npcId);
    if (!record) throw new CharacterApiError(404, 'npc missing');
    if (given) await giveNpcValues(record, given, null, false, list, keys, identity);
    else if (combat.kind === 'build') await saveNpcSheet(record, { version: SECTION_VERSION, build: combat.build, notes: '' }, null, null, list, keys, identity);
  };
}
