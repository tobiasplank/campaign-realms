/**
 * Combat values of NPCs, read from their own sheet when an encounter starts:
 * a stat block gives armor class, hit points, initiative, attacks and the
 * Constitution save as for monsters; class levels are derived like a
 * character sheet (every campaign option counts as unlocked, as on the NPC
 * page). Current hit points come from the NPC's play state, so a wounded
 * NPC enters the fight wounded. Opened in the DM's browser through the DM
 * key; NPCs without combat values or whose sheet can't be read are left out.
 */
import { clip, recordOf } from '../validate';
import { formatMessage } from '../ui/format';
import { sheetChase } from './pursuit';
import type { CampaignKeys } from '../campaign/keys';
import { commonerContentSources } from '../campaignContent/characterContent';
import { loadCampaignLibrary } from '../campaignContent/library';
import type { Identity } from '../crypto/identity';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../npcs/client';
import { parseNpcStatBlockPlay, parseNpcStatBlockSheet } from '../npcs/statBlock';
import type { NpcListResponse, NpcRecord } from '../npcs/wire';
import { UNARMED_STRIKE, weaponAttacks } from '../play/attacks';
import { companionHp } from '../play/companions';
import { currentHp, playLimits } from '../play/state';
import { createRulesContent, type ContentSource, type RulesContent } from '../rules/srd521/content';
import { deriveCharacterSheet } from '../rules/srd521/derive';
import type { CharacterBuild, CharacterSheet } from '../rules/srd521/types';
import { localize } from '../srd/content';
import { ATTACK_NAME_MAX, ATTACK_OPTIONS_MAX, type AttackOption } from './events';
import { attackOptionsOf, combatStatsOf, resourcesOf, type CombatStats } from './sources';
import { sheetSaves } from './actions';

/** Name of a sheet weapon's attack option (S2: the sheet's cards find their option by it) */
export function sheetWeaponName(ref: string, content: RulesContent, locale: string, unarmedName: string): string {
  const item = ref === UNARMED_STRIKE ? null : content.get('item', ref);
  return clip(item ? localize(item.name, locale) : unarmedName, ATTACK_NAME_MAX);
}

/**
 * Weapon attacks of a derived sheet as encounter attack options; with
 * `offHandName` ("{weapon}, off hand") Light weapons also give the extra
 * attack as a Bonus Action (S2)
 */
export function sheetAttackOptions(sheet: CharacterSheet, content: RulesContent, locale: string, unarmedName: string, offHandName?: string): AttackOption[] {
  return weaponAttacks(sheet, content)
    .filter((attack) => !attack.unusable)
    .flatMap((attack): AttackOption[] => {
      const item = attack.ref === UNARMED_STRIKE ? null : content.get('item', attack.ref);
      const weapon = item ? localize(item.name, locale) : unarmedName;
      const main: AttackOption = { name: sheetWeaponName(attack.ref, content, locale, unarmedName), toHit: attack.attackBonus, damage: attack.damage === '0' ? null : attack.damage, ...(attack.ranged ? { ranged: true as const } : {}), ...(attack.reach ? { reach: attack.reach } : {}), ...(attack.distance ? { range: [attack.distance[0], attack.distance[1]] as [number, number] } : {}), ...(attack.mastery ? { mastery: attack.mastery } : {}) };
      if (!offHandName || !attack.offHand) return [main];
      return [main, { ...main, name: clip(formatMessage(offHandName, { weapon }), ATTACK_NAME_MAX), damage: attack.offHand === '0' ? null : attack.offHand, cost: 'bonus' }];
    })
    .slice(0, ATTACK_OPTIONS_MAX);
}

/** Combat values of a derived sheet; `hp` is left at the maximum */
export function sheetCombatStats(sheet: CharacterSheet, content: RulesContent, locale: string, unarmedName: string): CombatStats {
  const attacks = sheetAttackOptions(sheet, content, locale, unarmedName);
  return {
    ac: sheet.armorClass.value,
    hpMax: Math.max(1, sheet.hitPoints.max),
    initMod: sheet.initiative,
    conSave: sheet.abilities.con.save,
    saves: sheetSaves(sheet),
    chase: sheetChase(sheet),
    ...(attacks.length > 0 ? { attacks } : {}),
  };
}

/** Current hit points within the maximum, or nothing when the NPC is unhurt */
const wounded = (stats: CombatStats, hp: number, temp: number): CombatStats => {
  const current = Math.min(stats.hpMax, Math.max(0, hp));
  return { ...stats, ...(current < stats.hpMax ? { hp: current } : {}), ...(temp > 0 ? { temp } : {}) };
};

async function statBlockStats(record: NpcRecord, list: NpcListResponse, keys: CampaignKeys, identity: Identity, locale: string): Promise<CombatStats | null> {
  const [sheet, play] = await Promise.all([
    openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity),
    openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity).catch(() => null),
  ]);
  if (!sheet.ok) return null;
  const data = recordOf(sheet.value.statBlock);
  const values = combatStatsOf(data);
  if (!values) return null;
  const actions = attackOptionsOf(data, locale);
  const resources = resourcesOf(sheet.value.statBlock, locale, play?.ok ? play.value : {});
  const stats = { ...values, ...actions, ...(resources.length > 0 ? { resources } : {}) };
  return play?.ok ? wounded(stats, companionHp(play.value, stats.hpMax), play.value.tempHp) : stats;
}

/** Rules content of NPCs with class levels: every campaign option counts as unlocked, as on the NPC page */
export async function npcRulesContent(campaignId: string, keys: CampaignKeys, identity: Identity, sources: readonly ContentSource[]): Promise<RulesContent> {
  // Without campaign content the SRD alone counts
  const library = await loadCampaignLibrary(campaignId, keys, identity).catch(() => null);
  return createRulesContent(
    library ? commonerContentSources(sources, library.ruleset.manifest, library.entries, new Map(library.entries.map((entry) => [entry.id, entry.handle.revision]))) : sources,
  );
}

export interface NpcCombatInput {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  /** SRD content as the campaign page loads it */
  sources: readonly ContentSource[];
  locale: string;
  /** Name of the Unarmed Strike attack */
  unarmedName: string;
}

/** Combat values by NPC id */
export async function loadNpcCombatStats(input: NpcCombatInput): Promise<Map<string, CombatStats>> {
  const { campaignId, keys, identity, locale } = input;
  const list = await fetchNpcs(campaignId);
  const result = new Map<string, CombatStats>();
  const builds: { record: NpcRecord; build: CharacterBuild }[] = [];
  await Promise.all(
    list.records.map(async (record) => {
      try {
        if (record.settings.combat === 'statblock') {
          const stats = await statBlockStats(record, list, keys, identity, locale);
          if (stats) result.set(record.id, stats);
        } else if (record.settings.combat === 'build') {
          const sheet = await openNpcSection(record, 'sheet', list, keys, identity);
          if (sheet.ok) builds.push({ record, build: sheet.value.build });
        }
      } catch (err) {
        console.warn('[encounters] Reading an NPC sheet failed:', err);
      }
    }),
  );
  if (builds.length === 0) return result;

  const content = await npcRulesContent(campaignId, keys, identity, input.sources);
  await Promise.all(
    builds.map(async ({ record, build }) => {
      try {
        const sheet = deriveCharacterSheet(build, content);
        const stats = sheetCombatStats(sheet, content, locale, input.unarmedName);
        const play = await openNpcSection(record, 'state', list, keys, identity).catch(() => null);
        // Exhaustion before the encounter weighs on a pursuit
        const exhaustion = play?.ok ? play.value.exhaustion : undefined;
        const withChase = exhaustion && stats.chase ? { ...stats, chase: { ...stats.chase, exhaustion } } : stats;
        result.set(record.id, play?.ok ? wounded(withChase, currentHp(play.value, playLimits(sheet, content, null)), play.value.tempHp) : withChase);
      } catch (err) {
        console.warn('[encounters] Deriving an NPC sheet failed:', err);
      }
    }),
  );
  return result;
}
