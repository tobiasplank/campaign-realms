/**
 * Turns a prepared encounter into the first events of a running one (phase
 * P5d): parties become their active characters, counted monsters get
 * numbered names, monster values go into DM-only 'stats' events and
 * monsters and NPCs (with the values of their own sheet) roll initiative right away (surprised ones with
 * disadvantage). Player characters roll their own; their modifier from the
 * sheet goes into the 'stats' event so DM roles can roll for them.
 */
import { clip, recordOf } from '../validate';
import { loadStatBlock } from '../companions/creatures';
import { newPid, REWARD_GROUPS_MAX, REWARD_LINES_MAX, rollInitiative, type CombatantImage, type InitEntry, type JoinedCombatant, type RewardPlan, type StatsEntry } from './events';
import { DEFAULT_LOOT_MODE, type LootMode, type EncounterPayload, type PreparedParticipant } from './prepared';
import { attackOptionsOf, resourcesOf, sourceKey, type CombatStats } from './sources';
import { savesOf } from './actions';
import { monsterChase } from './pursuit';
import { isLate, isSecretlyLate } from './latecomers';
import { characterSeat, numberedNames, participantSeat } from './surprise';

export interface LaunchContext {
  /** Names by `source:ref` */
  names: ReadonlyMap<string, string>;
  /** Values of campaign creatures by id */
  creatureStats: ReadonlyMap<string, CombatStats>;
  /** Values of NPCs from their own sheet, by NPC id */
  npcStats?: ReadonlyMap<string, CombatStats>;
  /** Active characters of each party (inactive ones left out) */
  partyMembers: ReadonlyMap<string, readonly string[]>;
  /** Player characters of the campaign that may take part */
  characters: ReadonlySet<string>;
  /** Seats of who is surprised (surprise.ts) */
  surprised: ReadonlySet<string>;
  unknownName: string;
  /** Initiative modifiers from the character sheets, by character id */
  characterInitMods?: ReadonlyMap<string, number>;
  /** Language of attack names */
  locale?: string;
  /** Pictures of monsters and NPCs by `source:ref` (G1); unknown NPCs have none */
  images?: ReadonlyMap<string, CombatantImage>;
  /** Loads an SRD stat block's values (injectable for tests) */
  srdStats?: (slug: string, locale: string) => Promise<CombatStats | null>;
}

export interface Launch {
  combatants: JoinedCombatant[];
  stats: StatsEntry[];
  initiatives: InitEntry[];
  /** Whoever comes in a later round, and whether players know nothing of it (arrivals.ts) */
  late: { pid: string; arrives: number; secret: boolean }[];
  /** Combatants of every participant, by participant key (for the factions) */
  members: { key: string; pids: string[] }[];
  /** Combatants of each monster or NPC participant, by participant key (for the reward plan) */
  groups: { key: string; pids: string[] }[];
}

async function loadSrdStats(slug: string, locale: string): Promise<CombatStats | null> {
  const block = await loadStatBlock(slug);
  if (!block) return null;
  const data = recordOf(block.data);
  const actions = attackOptionsOf(data, locale);
  const resources = resourcesOf(block.data, locale);
  const chase = monsterChase(data);
  return {
    ac: block.data.armorClass,
    hpMax: block.data.hitPoints.average,
    initMod: block.data.initiative,
    conSave: block.data.abilities.con.save,
    saves: savesOf(data),
    ...(chase ? { chase } : {}),
    ...actions,
    ...(resources.length > 0 ? { resources } : {}),
  };
}

export async function buildLaunch(participants: readonly PreparedParticipant[], ctx: LaunchContext, existingCharacters: ReadonlySet<string> = new Set()): Promise<Launch> {
  const srdStats = ctx.srdStats ?? loadSrdStats;
  const launch: Launch = { combatants: [], stats: [], initiatives: [], late: [], members: [], groups: [] };
  const seen = new Set(existingCharacters);

  const addCharacter = (characterId: string, { side, arrives }: PreparedParticipant, members: string[]) => {
    const late = arrives !== undefined;
    if (seen.has(characterId) || !ctx.characters.has(characterId)) return;
    seen.add(characterId);
    const pid = newPid();
    members.push(pid);
    const initMod = ctx.characterInitMods?.get(characterId);
    if (initMod !== undefined) launch.stats.push({ pid, ac: null, hpMax: null, initMod });
    launch.combatants.push({
      pid,
      name: ctx.names.get(sourceKey('pc', characterId)) ?? ctx.unknownName,
      side,
      kind: 'pc',
      characterId,
      ...(!late && ctx.surprised.has(characterSeat(characterId)) ? { surprised: true } : {}),
    });
  };
  const baseOf = (participant: PreparedParticipant) => clip(participant.label ?? ctx.names.get(sourceKey(participant.source, participant.ref)) ?? ctx.unknownName, 70) || ctx.unknownName;
  const numbered = numberedNames(participants, baseOf);
  const comesLater = ({ source, arrives, announced }: PreparedParticipant, pids: readonly string[]) => {
    if (arrives !== undefined) launch.late.push(...pids.map((pid) => ({ pid, arrives, secret: isSecretlyLate({ source, arrives, announced }) })));
  };

  for (const participant of participants) {
    const pids: string[] = [];
    launch.members.push({ key: participant.key, pids });
    if (participant.source === 'pc') {
      addCharacter(participant.ref, participant, pids);
      comesLater(participant, pids);
      continue;
    }
    if (participant.source === 'party') {
      for (const characterId of ctx.partyMembers.get(participant.ref) ?? []) addCharacter(characterId, participant, pids);
      comesLater(participant, pids);
      continue;
    }
    const stats =
      participant.source === 'srd'
        ? await srdStats(participant.ref, ctx.locale ?? 'en')
        : participant.source === 'creature'
          ? (ctx.creatureStats.get(participant.ref) ?? null)
          : (ctx.npcStats?.get(participant.ref) ?? null);
    const image = ctx.images?.get(sourceKey(participant.source, participant.ref));
    launch.groups.push({ key: participant.key, pids });
    for (let index = 1; index <= participant.count; index++) {
      const pid = newPid();
      const surprised = !isLate(participant) && ctx.surprised.has(participantSeat(participant.key, index));
      pids.push(pid);
      launch.combatants.push({
        pid,
        name: numbered(participant, index),
        side: participant.side,
        kind: participant.source === 'npc' ? 'npc' : 'monster',
        ...(surprised ? { surprised: true } : {}),
        ...(image ? { image } : {}),
      });
      const initMod = stats?.initMod ?? 0;
      launch.stats.push({
        pid,
        ac: stats?.ac ?? null,
        hpMax: stats?.hpMax ?? null,
        initMod,
        ...(stats?.attacks ? { attacks: stats.attacks } : {}),
        ...(stats?.conSave !== undefined ? { conSave: stats.conSave } : {}),
        ...(stats?.saves ? { saves: stats.saves } : {}),
        ...(stats?.multi ? { multi: stats.multi } : {}),
        ...(stats?.chase ? { chase: stats.chase } : {}),
        ...(stats?.hp !== undefined ? { hp: stats.hp } : {}),
        ...(stats?.temp ? { temp: stats.temp } : {}),
        ...(participant.source === 'npc' ? { npcId: participant.ref } : { source: `${participant.source}:${participant.ref}` }),
        // Every combatant counts its own uses
        ...(stats?.resources ? { resources: stats.resources } : {}),
      });
      launch.initiatives.push({ pid, ...rollInitiative(initMod, surprised) });
    }
    comesLater(participant, pids);
  }
  return launch;
}

/** The reward plan of a launched encounter: each opponent group's loot and XP by its combatants (phase E2) */
export function rewardPlan(
  payload: Pick<EncounterPayload, 'participants' | 'loot' | 'lootMode' | 'xp'>,
  groups: readonly { key: string; pids: string[] }[],
  /** The campaign's loot mode for encounters without their own */
  defaultLootMode: LootMode = DEFAULT_LOOT_MODE,
): RewardPlan {
  const byKey = new Map(payload.participants.map((participant) => [participant.key, participant]));
  const planned = groups
    .flatMap((group) => {
      const participant = byKey.get(group.key);
      if (!participant || group.pids.length === 0) return [];
      return [{ pids: group.pids, ...(participant.loot ? { loot: participant.loot.slice(0, REWARD_LINES_MAX) } : {}), ...(participant.xp !== undefined ? { xp: participant.xp } : {}) }];
    })
    .slice(0, REWARD_GROUPS_MAX);
  return {
    mode: payload.lootMode ?? defaultLootMode,
    groups: planned,
    ...(payload.loot?.items ? { items: payload.loot.items } : {}),
    ...(payload.loot?.coins ? { coins: payload.loot.coins } : {}),
    ...(payload.xp !== undefined ? { xp: payload.xp } : {}),
  };
}
