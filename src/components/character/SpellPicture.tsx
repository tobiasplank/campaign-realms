/**
 * The head of a spell's details: its picture beside the title (the symbol of
 * its school until it has one), level and school below it. The sheet, a fight
 * and every list of spells to choose from open the same.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import type { ContentEntry } from '../../lib/rules/srd521/types';
import type { SpellSchool } from '../../lib/srd/content';
import { entryImage } from '../../lib/srd/entryImage';
import { formatMessage } from '../../lib/ui/format';
import SrdAvatar from '../base/SrdAvatar';
import { SCHOOL_ICONS } from './schoolIcons';

export function spellLevelLabel(level: number, dictionary: TranslationDictionary): string {
  return level === 0 ? dictionary.rules.cantrip : formatMessage(dictionary.rules.spellLevel, { level });
}

/** Level and school, the line under the title */
export const spellSubtitle = (spell: ContentEntry<'spell'>, dictionary: TranslationDictionary): string =>
  [spellLevelLabel(spell.data.level, dictionary), dictionary.rules.spellSchools[spell.data.school]].join(' · ');

export default function SpellPicture({ spell }: { spell: { image?: unknown; data: { school: SpellSchool } } }) {
  return <SrdAvatar kind="spell" image={entryImage(spell)} size="lg" shape="square" fallback={SCHOOL_ICONS[spell.data.school]} />;
}
