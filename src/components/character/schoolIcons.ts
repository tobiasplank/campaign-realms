/** The symbol of each school of magic: stands for a spell until it has a picture of its own */
import type { SpellSchool } from '../../lib/srd/schema';
import type { IconName } from '../base/Icon';

export const SCHOOL_ICONS: Record<SpellSchool, IconName> = {
  abjuration: 'shield',
  conjuration: 'sparkles',
  divination: 'eye',
  enchantment: 'brain',
  evocation: 'flame',
  illusion: 'eye-off',
  necromancy: 'skull',
  transmutation: 'flask',
};
