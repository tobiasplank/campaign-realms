/**
 * Who can take part in an encounter (phase P5c), opened in the DM's
 * browser: SRD monsters (public list), campaign creatures, NPCs, player
 * characters and adventuring parties. Also loads and saves prepared
 * encounters (DM-only campaign content of kind 'encounter').
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import type { CampaignCharacterRecord } from '../characters/wire';
import { characterNames } from '../campaign/characterCards';
import { npcNames } from '../npcs/client';
import { loadMonsterIndex } from '../companions/creatures';
import { localize } from '../srd/content';
import { saveWithRetry } from '../campaignContent/library';
import type { EncounterPayload, ParticipantSource } from './prepared';
import { creatureAttack } from '../play/companions';
import { ATTACK_NAME_MAX, ATTACK_OPTIONS_MAX, LEGENDARY_ACTIONS, LEGENDARY_RESISTANCE, RESOURCES_MAX, type AttackOption, type ResourceEntry } from './events';
import { legendaryLimits, limitedEntries, limitIn, usesOf } from '../npcs/statBlock';
import type { MonsterData } from '../srd/schema';
import type { LocalizedText } from '../srd/content';

export interface SourceOption {
  source: ParticipantSource;
  ref: string;
  name: string;
  /** Challenge rating of monsters and creatures, as the list shows it */
  detail?: string;
  /** Values of campaign creatures (SRD stat blocks are loaded when the encounter starts) */
  stats?: CombatStats;
}

/** What the DM's browser needs of a monster: armor class, average hit points, initiative modifier */
export interface CombatStats {
  ac: number;
  hpMax: number;
  initMod: number;
  /** Attack rolls of the stat block's actions (phase P6c) */
  attacks?: AttackOption[];
  /** Constitution save bonus (phase P6d) */
  conSave?: number;
  /** Current hit points when below the maximum (NPCs read from their play state) */
  hp?: number;
  /** Temporary hit points (NPCs read from their play state) */
  temp?: number;
  /** Limited abilities of the stat block */
  resources?: ResourceEntry[];
}

/** What an NPC already spent, from its play state */
export interface SpentUses {
  legendaryActions?: number;
  legendaryResistances?: number;
  used?: Record<string, number>;
  inLair?: boolean;
}

/**
 * Limited abilities of a stat block: Legendary Actions (back at the start of
 * the creature's turn), Legendary Resistance and X/Day (not back during a
 * fight) and Recharge abilities (a d6 at the start of its turn).
 */
export function resourcesOf(data: MonsterData, locale: string, spent: SpentUses = {}): ResourceEntry[] {
  const legendary = legendaryLimits(data);
  const resources: ResourceEntry[] = [];
  const add = (resource: ResourceEntry, used: number | undefined) => {
    const value = Math.min(resource.max, Math.max(0, used ?? 0));
    resources.push(value > 0 ? { ...resource, spent: value } : resource);
  };
  const actions = limitIn(legendary.actions, spent.inLair === true);
  if (actions > 0) add({ key: LEGENDARY_ACTIONS, max: Math.min(actions, 20), reset: 'turn' }, spent.legendaryActions);
  const resistances = limitIn(legendary.resistances, spent.inLair === true);
  if (resistances > 0) add({ key: LEGENDARY_RESISTANCE, max: Math.min(resistances, 20), reset: 'day' }, spent.legendaryResistances);
  for (const item of limitedEntries(data)) {
    const name = localize(item.entry.name, locale).trim().slice(0, ATTACK_NAME_MAX);
    if (!name) continue;
    const base = { key: item.key, name, max: Math.min(usesOf(item.limit), 20) };
    add(item.limit.kind === 'recharge' ? { ...base, reset: 'recharge', min: item.limit.min } : { ...base, reset: 'day' }, spent.used?.[item.key]);
  }
  return resources.slice(0, RESOURCES_MAX);
}

/**
 * Attack rolls among a stat block's actions and bonus actions, read from the
 * English rules text (the numbers are the same in every language).
 */
export function attackOptionsOf(data: Record<string, unknown>, locale: string): AttackOption[] {
  const sections = data.sections as Partial<Record<string, { entries?: readonly { name: LocalizedText; text: LocalizedText }[] }>> | undefined;
  const options: AttackOption[] = [];
  for (const key of ['actions', 'bonusActions']) {
    for (const entry of sections?.[key]?.entries ?? []) {
      const attack = creatureAttack(entry.text.en ?? localize(entry.text, locale));
      const name = localize(entry.name, locale).trim().slice(0, ATTACK_NAME_MAX);
      if (attack && name && attack.toHit >= -10 && attack.toHit <= 30) options.push({ name, toHit: attack.toHit, damage: attack.damage });
    }
  }
  return options.slice(0, ATTACK_OPTIONS_MAX);
}

/** Combat values of a stat block (MonsterData), or null when it lacks them */
export function combatStatsOf(data: Record<string, unknown>): CombatStats | null {
  const ac = data.armorClass;
  const init = data.initiative;
  const hp = (data.hitPoints as { average?: unknown } | undefined)?.average;
  const conSave = (data.abilities as { con?: { save?: unknown } } | undefined)?.con?.save;
  if (!Number.isInteger(ac) || !Number.isInteger(init) || !Number.isInteger(hp)) return null;
  return { ac: ac as number, hpMax: hp as number, initMod: init as number, ...(Number.isInteger(conSave) ? { conSave: conSave as number } : {}) };
}

export interface EncounterSources {
  srd: SourceOption[];
  creatures: SourceOption[];
  npcs: SourceOption[];
  characters: SourceOption[];
}

export const sourceKey = (source: ParticipantSource, ref: string): string => `${source}:${ref}`;

/** Challenge rating as printed: 0.125 becomes 1/8 */
export function formatChallenge(value: number): string {
  if (value === 0.125) return '1/8';
  if (value === 0.25) return '1/4';
  if (value === 0.5) return '1/2';
  return String(value);
}

export async function loadEncounterSources(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  records: readonly CampaignCharacterRecord[],
  locale: string,
): Promise<EncounterSources> {
  const [index, creatureRows, npcs, characters] = await Promise.all([
    loadMonsterIndex(),
    fetchCampaignContent(campaignId, ['creature']),
    npcNames(campaignId, keys, identity).catch(() => new Map<string, string>()),
    characterNames(campaignId, records, identity).catch(() => new Map<string, string>()),
  ]);
  const creatures: SourceOption[] = [];
  await Promise.all(
    creatureRows.map(async (record) => {
      const opened = await openCampaignContent(record, keys, identity).catch(() => null);
      if (opened?.ok && opened.value.kind === 'creature') {
        const challenge = Number(opened.value.payload.data.challengeRating);
        const values = combatStatsOf(opened.value.payload.data);
        const attacks = attackOptionsOf(opened.value.payload.data, locale);
        const resources = resourcesOf(opened.value.payload.data as unknown as MonsterData, locale);
        const stats = values ? { ...values, ...(attacks.length > 0 ? { attacks } : {}), ...(resources.length > 0 ? { resources } : {}) } : null;
        creatures.push({
          ...(stats ? { stats } : {}),
          source: 'creature',
          ref: record.id,
          name: localize(opened.value.payload.name, locale),
          ...(Number.isFinite(challenge) ? { detail: formatChallenge(challenge) } : {}),
        });
      }
    }),
  );
  const byName = (a: SourceOption, b: SourceOption) => a.name.localeCompare(b.name, locale);
  return {
    srd: index.map((entry) => ({ source: 'srd' as const, ref: entry.slug, name: localize(entry.name, locale), detail: formatChallenge(entry.challengeRating) })).sort(byName),
    creatures: creatures.sort(byName),
    npcs: [...npcs].map(([ref, name]) => ({ source: 'npc' as const, ref, name })).sort(byName),
    characters: [...characters].map(([ref, name]) => ({ source: 'pc' as const, ref, name })).sort(byName),
  };
}

export interface OpenEncounter {
  id: string;
  payload: EncounterPayload;
  handle: ContentHandle;
  updatedAt: string;
}

export async function loadPreparedEncounters(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenEncounter[]> {
  const records = await fetchCampaignContent(campaignId, ['encounter']);
  const opened = await Promise.all(
    records.map(async (record): Promise<OpenEncounter | null> => {
      const result = await openCampaignContent(record, keys, identity).catch(() => null);
      return result?.ok && result.value.kind === 'encounter' ? { id: record.id, payload: result.value.payload, handle: result.handle, updatedAt: record.updatedAt } : null;
    }),
  );
  return opened.filter((item): item is OpenEncounter => item !== null).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function savePreparedEncounter(campaignId: string, payload: EncounterPayload, previous: ContentHandle | null, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> {
  return saveWithRetry(() => saveCampaignContent({ campaignId, kind: 'encounter', visibility: 'gm', payload, previous: previous ?? undefined }, keys, identity));
}

export const deletePreparedEncounter = (campaignId: string, id: string): Promise<void> => deleteCampaignContent(campaignId, id);
