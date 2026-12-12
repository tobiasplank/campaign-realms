/**
 * Turns a prepared encounter into the first events of a running one (phase
 * P5d): parties become their active characters, counted monsters get
 * numbered names, monster values go into DM-only 'stats' events and
 * monsters and NPCs (with the values of their own sheet) roll initiative right away (surprised ones with
 * disadvantage). Player characters roll their own; their modifier from the
 * sheet goes into the 'stats' event so DM roles can roll for them.
 */
import { loadStatBlock } from '../companions/creatures';
import { newPid, rollInitiative, type InitEntry, type JoinedCombatant, type StatsEntry } from './events';
import type { EncounterSide, PreparedParticipant } from './prepared';
import { attackOptionsOf, resourcesOf, sourceKey, type CombatStats } from './sources';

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
  /** Sides that are surprised */
  surprised: ReadonlySet<EncounterSide>;
  unknownName: string;
  /** Initiative modifiers from the character sheets, by character id */
  characterInitMods?: ReadonlyMap<string, number>;
  /** Language of attack names */
  locale?: string;
  /** Loads an SRD stat block's values (injectable for tests) */
  srdStats?: (slug: string, locale: string) => Promise<CombatStats | null>;
}

export interface Launch {
  combatants: JoinedCombatant[];
  stats: StatsEntry[];
  initiatives: InitEntry[];
}

async function loadSrdStats(slug: string, locale: string): Promise<CombatStats | null> {
  const block = await loadStatBlock(slug);
  if (!block) return null;
  const attacks = attackOptionsOf(block.data as unknown as Record<string, unknown>, locale);
  const resources = resourcesOf(block.data, locale);
  return {
    ac: block.data.armorClass,
    hpMax: block.data.hitPoints.average,
    initMod: block.data.initiative,
    conSave: block.data.abilities.con.save,
    ...(attacks.length > 0 ? { attacks } : {}),
    ...(resources.length > 0 ? { resources } : {}),
  };
}

export async function buildLaunch(participants: readonly PreparedParticipant[], ctx: LaunchContext, existingCharacters: ReadonlySet<string> = new Set()): Promise<Launch> {
  const srdStats = ctx.srdStats ?? loadSrdStats;
  const launch: Launch = { combatants: [], stats: [], initiatives: [] };
  const seen = new Set(existingCharacters);

  const addCharacter = (characterId: string, side: EncounterSide) => {
    if (seen.has(characterId) || !ctx.characters.has(characterId)) return;
    seen.add(characterId);
    const pid = newPid();
    const initMod = ctx.characterInitMods?.get(characterId);
    if (initMod !== undefined) launch.stats.push({ pid, ac: null, hpMax: null, initMod });
    launch.combatants.push({
      pid,
      name: ctx.names.get(sourceKey('pc', characterId)) ?? ctx.unknownName,
      side,
      kind: 'pc',
      characterId,
      ...(ctx.surprised.has(side) ? { surprised: true } : {}),
    });
  };

  for (const participant of participants) {
    const surprised = ctx.surprised.has(participant.side);
    if (participant.source === 'pc') {
      addCharacter(participant.ref, participant.side);
      continue;
    }
    if (participant.source === 'party') {
      for (const characterId of ctx.partyMembers.get(participant.ref) ?? []) addCharacter(characterId, participant.side);
      continue;
    }
    const base = (participant.label ?? ctx.names.get(sourceKey(participant.source, participant.ref)) ?? ctx.unknownName).slice(0, 70);
    const stats =
      participant.source === 'srd'
        ? await srdStats(participant.ref, ctx.locale ?? 'en')
        : participant.source === 'creature'
          ? (ctx.creatureStats.get(participant.ref) ?? null)
          : (ctx.npcStats?.get(participant.ref) ?? null);
    for (let index = 1; index <= participant.count; index++) {
      const pid = newPid();
      launch.combatants.push({
        pid,
        name: participant.count > 1 ? `${base} ${index}` : base,
        side: participant.side,
        kind: participant.source === 'npc' ? 'npc' : 'monster',
        ...(surprised ? { surprised: true } : {}),
      });
      const initMod = stats?.initMod ?? 0;
      launch.stats.push({
        pid,
        ac: stats?.ac ?? null,
        hpMax: stats?.hpMax ?? null,
        initMod,
        ...(stats?.attacks ? { attacks: stats.attacks } : {}),
        ...(stats?.conSave !== undefined ? { conSave: stats.conSave } : {}),
        ...(stats?.hp !== undefined ? { hp: stats.hp } : {}),
        ...(stats?.temp ? { temp: stats.temp } : {}),
        ...(participant.source === 'npc' ? { npcId: participant.ref } : { source: `${participant.source}:${participant.ref}` }),
        // Every combatant counts its own uses
        ...(stats?.resources ? { resources: stats.resources } : {}),
      });
      launch.initiatives.push({ pid, ...rollInitiative(initMod, surprised) });
    }
  }
  return launch;
}
