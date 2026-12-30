/**
 * Attacks of a derived sheet as encounter attack options, and the rules
 * content NPCs with class levels are derived with. Their combat values when a
 * fight starts: npcCombatStats.ts, which only a start loads.
 */
import { clip } from '../validate';
import { formatMessage } from '../ui/format';
import type { CampaignKeys } from '../campaign/keys';
import { commonerContentSources } from '../campaignContent/characterContent';
import { loadCampaignLibrary } from '../campaignContent/library';
import type { Identity } from '../crypto/identity';
import { UNARMED_STRIKE, weaponAttacks, type WeaponAttack } from '../play/attacks';
import { createRulesContent, type ContentSource, type RulesContent } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import { localize } from '../srd/content';
import { ATTACK_NAME_MAX, ATTACK_OPTIONS_MAX, type AttackOption } from './events';

/** Name of a sheet weapon's attack option (S2: the sheet's cards find their option by it) */
export function sheetWeaponName(ref: string, content: RulesContent, locale: string, unarmedName: string): string {
  const item = ref === UNARMED_STRIKE ? null : content.get('item', ref);
  return clip(item ? localize(item.name, locale) : unarmedName, ATTACK_NAME_MAX);
}

/** A weapon's attack as an encounter attack option */
export const weaponOption = (attack: WeaponAttack, name: string): AttackOption => ({
  name,
  toHit: attack.attackBonus,
  damage: attack.damage === '0' ? null : attack.damage,
  ...(attack.ranged ? { ranged: true as const } : {}),
  ...(attack.reach ? { reach: attack.reach } : {}),
  ...(attack.distance ? { range: [attack.distance[0], attack.distance[1]] as [number, number] } : {}),
  ...(attack.mastery ? { mastery: attack.mastery } : {}),
});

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
      const main = weaponOption(attack, sheetWeaponName(attack.ref, content, locale, unarmedName));
      if (!offHandName || !attack.offHand) return [main];
      return [main, { ...main, name: clip(formatMessage(offHandName, { weapon }), ATTACK_NAME_MAX), damage: attack.offHand === '0' ? null : attack.offHand, cost: 'bonus' }];
    })
    .slice(0, ATTACK_OPTIONS_MAX);
}

/** Rules content of NPCs with class levels: every campaign option counts as unlocked, as on the NPC page */
export async function npcRulesContent(campaignId: string, keys: CampaignKeys, identity: Identity, sources: readonly ContentSource[]): Promise<RulesContent> {
  // Without campaign content the SRD alone counts
  const library = await loadCampaignLibrary(campaignId, keys, identity).catch(() => null);
  return createRulesContent(
    library ? commonerContentSources(sources, library.ruleset.manifest, library.entries, new Map(library.entries.map((entry) => [entry.id, entry.handle.revision]))) : sources,
  );
}
