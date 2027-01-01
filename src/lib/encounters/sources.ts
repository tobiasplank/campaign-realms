/**
 * Who can take part in an encounter (phase P5c), opened in the DM's
 * browser: SRD monsters (public list), campaign creatures, NPCs, player
 * characters and adventuring parties. Also loads and saves prepared
 * encounters (DM-only campaign content of kind 'encounter').
 */
import { clip } from '../validate';
import type { CampaignKeys } from '../campaign/keys';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, requestContentRow, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import type { ContentRecord } from '../campaignContent/wire';
import { LIBRARY_CONTENT } from '../campaignContent/kinds';
import { ENCOUNTER_CONTENT } from './kinds';
import type { CampaignCharacterRecord } from '../characters/wire';
import { characterNames } from '../campaign/characterCards';
import { fetchNpcs, openNpcSection } from '../npcs/client';
import { loadMonsterIndex } from '../companions/creatures';
import { localize } from '../srd/content';
import { disabledKeys, saveWithRetry } from '../campaignContent/library';
import { ownKey, srdKey } from '../campaignContent/resolve';
import { keepAiMark } from '../campaignContent/aiMark';
import type { EncounterPayload, ParticipantSource } from './prepared';
import { multiattackOf, savesOf, statBlockActions } from './actions';
import { monsterChase, type ChaseValues } from './pursuit';
import type { Ability } from '../srd/schema';
import { ATTACK_NAME_MAX, LEGENDARY_ACTIONS, LEGENDARY_RESISTANCE, RESOURCES_MAX, type AttackOption, type ResourceEntry } from './events';
import { legendaryLimits, limitedEntries, limitIn, usesOf } from '../npcs/statBlock';
import { parseContentData, type MonsterData, type SrdEdition } from '../srd/schema';
import type { LocalizedText } from '../srd/content';

export interface SourceOption {
  source: ParticipantSource;
  ref: string;
  name: string;
  /** The campaign disabled it: encounters that have it keep it, nothing offers it */
  disabled?: true;
  /** Challenge rating of monsters and creatures, as the list shows it */
  detail?: string;
  /** Creature type of monsters and creatures */
  creatureType?: string;
  /** SRD 5.1 creatures (S6): the list names the edition */
  edition?: SrdEdition;
  /** Values of campaign creatures (SRD stat blocks are loaded when the encounter starts) */
  stats?: CombatStats;
  /** Campaign creatures: the stat block, for the details */
  statBlock?: { name: LocalizedText; data: MonsterData };
  /** NPCs and characters: public id of their sheet page */
  publicId?: string;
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
  /** Save bonuses of all abilities (phase E5) */
  saves?: Partial<Record<Ability, number>>;
  /** Multiattack: attack names in order (phase E5) */
  multi?: string[];
  /** Current hit points when below the maximum (NPCs read from their play state) */
  hp?: number;
  /** Temporary hit points (NPCs read from their play state) */
  temp?: number;
  /** Limited abilities of the stat block */
  resources?: ResourceEntry[];
  /** Pursuit values (phase E6) */
  chase?: ChaseValues;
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
    const name = clip(localize(item.entry.name, locale), ATTACK_NAME_MAX);
    if (!name) continue;
    const base = { key: item.key, name, max: Math.min(usesOf(item.limit), 20) };
    add(item.limit.kind === 'recharge' ? { ...base, reset: 'recharge', min: item.limit.min } : { ...base, reset: 'day' }, spent.used?.[item.key]);
  }
  return resources.slice(0, RESOURCES_MAX);
}

/**
 * Actions of a stat block (attacks and save actions, phase E5) and its
 * Multiattack, read from the English rules text.
 */
export function attackOptionsOf(data: Record<string, unknown>, locale: string): { attacks?: AttackOption[]; multi?: string[] } {
  const attacks = statBlockActions(data, locale);
  const multi = multiattackOf(data, attacks, locale);
  return { ...(attacks.length > 0 ? { attacks } : {}), ...(multi.length > 1 ? { multi } : {}) };
}

/** Combat values of a stat block (MonsterData), or null when it lacks them */
export function combatStatsOf(data: Record<string, unknown>): CombatStats | null {
  const ac = data.armorClass;
  const init = data.initiative;
  const hp = (data.hitPoints as { average?: unknown } | undefined)?.average;
  const saves = savesOf(data);
  if (!Number.isInteger(ac) || !Number.isInteger(init) || !Number.isInteger(hp)) return null;
  const chase = monsterChase(data);
  return {
    ac: ac as number,
    hpMax: hp as number,
    initMod: init as number,
    ...(saves.con !== undefined ? { conSave: saves.con } : {}),
    ...(Object.keys(saves).length > 0 ? { saves } : {}),
    ...(chase ? { chase } : {}),
  };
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
  const [index, rows, npcs, characters] = await Promise.all([
    loadMonsterIndex(),
    fetchCampaignContent(campaignId, ['creature', 'ruleset']),
    npcDirectory(campaignId, keys, identity).catch(() => new Map<string, { name: string; publicId: string }>()),
    characterNames(campaignId, records, identity).catch(() => new Map<string, string>()),
  ]);
  const creatures: SourceOption[] = [];
  const excluded = await disabledKeys(rows, keys, identity);
  const off = (key: string) => (excluded.has(key) ? { disabled: true as const } : {});
  await Promise.all(
    rows.filter((record) => record.kind === 'creature').map(async (record) => {
      const opened = await openCampaignContent(LIBRARY_CONTENT, record, keys, identity).catch(() => null);
      if (opened?.ok && opened.value.kind === 'creature' && mayUse(opened.handle)) {
        const challenge = Number(opened.value.payload.data.challengeRating);
        const values = combatStatsOf(opened.value.payload.data);
        const actions = attackOptionsOf(opened.value.payload.data, locale);
        const monster = parseContentData('monster', opened.value.payload.data);
        const resources = monster ? resourcesOf(monster, locale) : [];
        const stats = values ? { ...values, ...actions, ...(resources.length > 0 ? { resources } : {}) } : null;
        creatures.push({
          ...(stats ? { stats } : {}),
          ...(monster ? { statBlock: { name: opened.value.payload.name, data: monster } } : {}),
          source: 'creature',
          ref: record.id,
          name: localize(opened.value.payload.name, locale),
          ...off(ownKey(record.id)),
          ...(monster ? { creatureType: monster.creatureType } : {}),
          ...(Number.isFinite(challenge) ? { detail: formatChallenge(challenge) } : {}),
        });
      }
    }),
  );
  const byName = (a: SourceOption, b: SourceOption) => a.name.localeCompare(b.name, locale);
  return {
    srd: index
      .map((entry) => ({ source: 'srd' as const, ref: entry.slug, name: localize(entry.name, locale), ...off(srdKey('monster', entry.slug)), detail: formatChallenge(entry.challengeRating), ...(entry.creatureType ? { creatureType: entry.creatureType } : {}), ...(entry.edition ? { edition: entry.edition } : {}) }))
      .sort(byName),
    creatures: creatures.sort(byName),
    npcs: [...npcs].map(([ref, npc]) => ({ source: 'npc' as const, ref, name: npc.name, publicId: npc.publicId })).sort(byName),
    characters: [...characters].map(([ref, name]) => {
      const publicId = records.find((record) => record.id === ref)?.publicId;
      return { source: 'pc' as const, ref, name, ...(publicId ? { publicId } : {}) };
    }).sort(byName),
  };
}

/** Names and page ids of the NPCs the DM can open */
async function npcDirectory(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, { name: string; publicId: string }>> {
  const list = await fetchNpcs(campaignId);
  const found = new Map<string, { name: string; publicId: string }>();
  await Promise.all(
    list.records.map(async (record) => {
      const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
      if (card?.ok) found.set(record.id, { name: card.value.name, publicId: record.publicId });
    }),
  );
  return found;
}

export interface OpenEncounter {
  id: string;
  payload: EncounterPayload;
  handle: ContentHandle;
  updatedAt: string;
}

async function openPrepared(record: ContentRecord, keys: CampaignKeys, identity: Identity): Promise<OpenEncounter | null> {
  const result = await openCampaignContent(ENCOUNTER_CONTENT, record, keys, identity);
  return result.ok && result.value.kind === 'encounter' ? { id: record.id, payload: result.value.payload, handle: result.handle, updatedAt: record.updatedAt } : null;
}

export async function loadPreparedEncounters(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenEncounter[]> {
  const records = await fetchCampaignContent(campaignId, ['encounter']);
  const opened = await Promise.all(records.map((record) => openPrepared(record, keys, identity).catch(() => null)));
  return opened.filter((item): item is OpenEncounter => item !== null).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * `previous` is the stored encounter; its assistant mark stays on edits (D5).
 * Returns what is stored now, so a list can show and start it before it loads again.
 */
export async function savePreparedEncounter(campaignId: string, payload: EncounterPayload, previous: Pick<OpenEncounter, 'handle' | 'payload'> | null, keys: CampaignKeys, identity: Identity): Promise<OpenEncounter> {
  const marked = keepAiMark(payload, previous?.payload);
  const handle = await saveWithRetry(() => saveCampaignContent(ENCOUNTER_CONTENT, { campaignId, kind: 'encounter', visibility: 'gm', payload: marked, previous: previous?.handle }, keys, identity));
  return { id: handle.id, payload: marked, handle, updatedAt: new Date().toISOString() };
}

/** The list with an encounter as it was just stored, newest first */
export const withStored = (list: readonly OpenEncounter[], stored: OpenEncounter): OpenEncounter[] => [stored, ...list.filter((item) => item.id !== stored.id)];

/** How often a mark is tried again on what someone else stored in the meantime */
const MARK_RETRIES = 2;

/**
 * Marks a prepared encounter as played. When it was changed since it was
 * loaded (409), the newest version gets the mark, so no change is lost; one
 * that was deleted needs none.
 */
export async function markPlayed(campaignId: string, stored: OpenEncounter, playedAt: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  let current = stored;
  for (let attempt = 0; ; attempt++) {
    try {
      await savePreparedEncounter(campaignId, { ...current.payload, playedAt }, current, keys, identity);
      return;
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409 || attempt >= MARK_RETRIES) throw err;
      const record = await requestContentRow(campaignId, stored.id);
      if (!record) return;
      const newest = await openPrepared(record, keys, identity);
      if (!newest) throw err;
      current = newest;
    }
  }
}

export const deletePreparedEncounter = (campaignId: string, id: string): Promise<void> => deleteCampaignContent(campaignId, id);
