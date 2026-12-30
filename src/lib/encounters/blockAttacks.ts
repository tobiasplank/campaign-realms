/**
 * The attacks of an NPC with a stat block in a fight (plan
 * 20261229_plan_npc_like_characters.md, section 4.1): what rests is left out,
 * an attack with the values of its weapon gets them, and weapons from the
 * inventory follow.
 */
import { activeBlock, type BlockWeapons } from '../npcs/blockUses';
import { entryKey } from '../npcs/gearFill';
import { localize, type LocalizedText } from '../srd/content';
import { MONSTER_SECTIONS, type NpcBlock } from '../srd/schema';
import { clip, recordOf } from '../validate';
import { ATTACK_NAME_MAX, ATTACK_OPTIONS_MAX, type AttackOption } from './events';
import { weaponOption } from './npcCombat';
import { attackOptionsOf } from './sources';

const optionName = (name: LocalizedText, locale: string) => clip(localize(name, locale), ATTACK_NAME_MAX);

/** `weapons` null: nobody could read what the NPC carries, so the stat block's own values count */
export function blockAttacks(data: NpcBlock, weapons: BlockWeapons | null, weaponName: (ref: string) => LocalizedText | undefined, locale: string): { attacks?: AttackOption[]; multi?: string[] } {
  const { attacks = [], multi } = attackOptionsOf(recordOf(activeBlock(data)), locale);
  const replaced = new Map<string, AttackOption>();
  for (const section of MONSTER_SECTIONS) {
    data.sections[section]?.entries.forEach((entry, index) => {
      const linked = entry.use === 'weapon' ? weapons?.linked.get(entryKey(section, index)) : undefined;
      const name = optionName(entry.name, locale);
      if (linked) replaced.set(name, weaponOption(linked.attack, name));
    });
  }
  const own = (weapons?.own ?? []).flatMap((attack) => {
    const name = weaponName(attack.ref);
    return name ? [weaponOption(attack, optionName(name, locale))] : [];
  });
  const all = [
    ...attacks
      .map((option) => {
        const weapon = replaced.get(option.name);
        return weapon ? { ...weapon, ...(option.cost ? { cost: option.cost } : {}) } : option;
      })
      .slice(0, Math.max(0, ATTACK_OPTIONS_MAX - own.length)),
    ...own,
  ].slice(0, ATTACK_OPTIONS_MAX);
  return { ...(all.length > 0 ? { attacks: all } : {}), ...(multi ? { multi } : {}) };
}
