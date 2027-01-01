/**
 * Combat values of NPCs, read from their own sheet when an encounter starts:
 * a stat block gives armor class, hit points, initiative, attacks and the
 * Constitution save as for monsters; class levels are derived like a
 * character sheet (every campaign option counts as unlocked, as on the NPC
 * page). Current hit points come from the NPC's play state, so a wounded
 * NPC enters the fight wounded. Opened in the DM's browser through the DM
 * key; NPCs without combat values or whose sheet can't be read are left out.
 */
import { recordOf } from '../validate';
import { sheetChase } from './pursuit';
import type { CampaignKeys } from '../campaign/keys';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import { openNpcSection, openNpcSectionWith } from '../npcs/client';
import { fetchCheckedNpcs } from '../npcs/formerValues';
import { parseNpcStatBlockPlay, parseNpcStatBlockSheet } from '../npcs/statBlock';
import { activeBlock, blockWeapons, type BlockWeapons } from '../npcs/blockUses';
import { blockSheet } from '../npcs/blockSheet';
import { blockGear } from '../npcs/gearFill';
import { countingChanges, fetchInventory, openInventory } from '../campaign/inventoryStore';
import { loadCurrencyBook } from '../campaign/currencyStore';
import { campaignSheetContext } from '../items/carried';
import { loadConditionSettings } from '../items/conditionStore';
import type { LocalizedText } from '../srd/content';
import type { NpcBlock } from '../srd/schema';
import type { NpcListResponse, NpcRecord } from '../npcs/wire';
import { companionHp } from '../play/companions';
import { currentHp, playLimits } from '../play/state';
import type { ContentSource, RulesContent } from '../rules/srd521/content';
import { deriveCharacterSheet } from '../rules/srd521/derive';
import type { CharacterBuild, CharacterSheet } from '../rules/srd521/types';
import { npcRulesContent, sheetAttackOptions } from './npcCombat';
import { blockAttacks } from './blockAttacks';
import { combatStatsOf, resourcesOf, type CombatStats } from './sources';
import { sheetSaves } from './actions';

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

interface CarriedWeapons {
  weaponsOf: (npcId: string, data: NpcBlock, attuned: readonly string[]) => BlockWeapons | null;
  nameOf: (ref: string) => LocalizedText | undefined;
}

/** What these NPCs can attack with from their inventories; an inventory that can't be read whole counts as unknown */
async function carriedWeapons(campaignId: string, keys: CampaignKeys, identity: Identity, npcIds: readonly string[], loadContent: () => Promise<RulesContent>): Promise<CarriedWeapons> {
  const [content, response, { book }, { settings }] = await Promise.all([loadContent(), fetchInventory(campaignId, [...npcIds]), loadCurrencyBook(campaignId, keys, identity), loadConditionSettings(campaignId, keys, identity)]);
  const { entries, unread } = await openInventory(campaignId, response, { kind: 'dm', keys });
  const own = (name: string) => name;
  return {
    weaponsOf: (npcId, data, attuned) => {
      if (!npcIds.includes(npcId) || unread.some(({ entry }) => entry.characterId === npcId)) return null;
      const context = campaignSheetContext({ items: [], coins: 0 }, { changes: countingChanges(entries, npcId, book, settings), book, conditions: settings });
      return blockWeapons(data, blockSheet(data, { skill: own, sense: own }), blockGear(data, content), context, attuned, content);
    },
    nameOf: (ref) => content.get('item', ref)?.name,
  };
}

function once<T>(load: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () => (running ??= load());
}

async function statBlockStats(record: NpcRecord, list: NpcListResponse, keys: CampaignKeys, identity: Identity, locale: string, gear: Promise<CarriedWeapons | null>, onUnconfirmed: () => void): Promise<CombatStats | null> {
  const [sheet, play] = await Promise.all([
    openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity),
    openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity).catch(() => null),
  ]);
  if ((sheet.ok && !mayUse(sheet)) || (play?.ok && !mayUse(play))) onUnconfirmed();
  if (!sheet.ok || !mayUse(sheet)) return null;
  const data = sheet.value.statBlock;
  const values = combatStatsOf(recordOf(data));
  if (!values) return null;
  const carried = await gear.catch((err: unknown) => {
    console.error('[encounters] Reading what the NPCs carry failed:', err instanceof Error ? err.name : 'unknown');
    return null;
  });
  const actions = carried ? blockAttacks(data, carried.weaponsOf(record.id, data, play?.ok ? (play.value.attuned ?? []) : []), carried.nameOf, locale) : blockAttacks(data, null, () => undefined, locale);
  const resources = resourcesOf(activeBlock(data), locale, play?.ok ? play.value : {});
  const stats = { ...values, ...actions, ...(resources.length > 0 ? { resources } : {}) };
  return play?.ok ? wounded(stats, companionHp(play.value, stats.hpMax), play.value.tempHp) : stats;
}

export interface NpcCombatInput {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  /** SRD content as the campaign page loads it */
  sources: readonly ContentSource[];
  locale: string;
  /** Who joins the fight: what they carry gives them attacks */
  npcIds: readonly string[];
  /** Name of the Unarmed Strike attack */
  unarmedName: string;
  /** An NPC of the fight a former member wrote and no DM confirmed: without values, and nothing is booked on it */
  onUnconfirmed?: (npcId: string) => void;
}

/** Combat values by NPC id */
export async function loadNpcCombatStats(input: NpcCombatInput): Promise<Map<string, CombatStats>> {
  const { campaignId, keys, identity, locale } = input;
  const list = await fetchCheckedNpcs(campaignId, keys, identity, input.npcIds);
  const unconfirmed = (npcId: string) => {
    if (input.npcIds.includes(npcId)) input.onUnconfirmed?.(npcId);
  };
  const result = new Map<string, CombatStats>();
  const content = once(() => npcRulesContent(campaignId, keys, identity, input.sources));
  const armed = list.records.filter((record) => record.settings.combat === 'statblock' && input.npcIds.includes(record.id)).map(({ id }) => id);
  const gear = armed.length > 0 ? carriedWeapons(campaignId, keys, identity, armed, content) : Promise.resolve(null);
  // Every NPC that waits for it says so itself
  gear.catch(() => undefined);
  const builds: { record: NpcRecord; build: CharacterBuild; play: Awaited<ReturnType<typeof openNpcSection<'state'>>> | null }[] = [];
  await Promise.all(
    list.records.map(async (record) => {
      try {
        if (record.settings.combat === 'statblock') {
          const stats = await statBlockStats(record, list, keys, identity, locale, gear, () => unconfirmed(record.id));
          if (stats) result.set(record.id, stats);
        } else if (record.settings.combat === 'build') {
          const [sheet, play] = await Promise.all([openNpcSection(record, 'sheet', list, keys, identity), openNpcSection(record, 'state', list, keys, identity).catch(() => null)]);
          if ((sheet.ok && !mayUse(sheet)) || (play?.ok && !mayUse(play))) unconfirmed(record.id);
          if (sheet.ok && mayUse(sheet)) builds.push({ record, build: sheet.value.build, play });
        }
      } catch (err) {
        console.warn('[encounters] Reading an NPC sheet failed:', err);
      }
    }),
  );
  if (builds.length === 0) return result;

  const rules = await content();
  await Promise.all(
    builds.map(async ({ record, build, play }) => {
      try {
        const sheet = deriveCharacterSheet(build, rules);
        const stats = sheetCombatStats(sheet, rules, locale, input.unarmedName);
        // Exhaustion before the encounter weighs on a pursuit
        const exhaustion = play?.ok ? play.value.exhaustion : undefined;
        const withChase = exhaustion && stats.chase ? { ...stats, chase: { ...stats.chase, exhaustion } } : stats;
        result.set(record.id, play?.ok ? wounded(withChase, currentHp(play.value, playLimits(sheet, rules, null)), play.value.tempHp) : withChase);
      } catch (err) {
        console.warn('[encounters] Deriving an NPC sheet failed:', err);
      }
    }),
  );
  return result;
}
