/**
 * What the details of a character's spell show: its values and text first,
 * then what the character's higher slots change and where it comes from. The spellbook of the sheet and the one
 * of a fight open the same. Its picture stands on top, or the symbol of its school until
 * it has one.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/assistant';
import '../../../i18n/parts/characters';
import { playLimits } from '../../../lib/play/state';
import { slotLevels, statsFor, type CastingStats, type SpellbookEntry } from '../../../lib/play/spellbook';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { ContentEntry } from '../../../lib/rules/srd521/types';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { entryImage } from '../../../lib/srd/entryImage';
import { useSrdPictures } from '../../../lib/srd/useSrdPicture';
import SrdAvatar from '../../base/SrdAvatar';
import { AiStageTag } from '../../campaign/assistant/AiTag';
import type { RulesLabels } from '../labels';
import { SCHOOL_ICONS } from '../schoolIcons';
import { SpellDetails } from '../wizard/SpellPicker';
import { HigherLevels, SpellSources } from './SpellCards';

interface SpellDetailBodyProps {
  spell: ContentEntry<'spell'>;
  /** The spell as the character has it; null for one it only looks at */
  entry: SpellbookEntry | null;
  sheet: CharacterSheet;
  stats: readonly CastingStats[];
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  locale: string;
}

export default function SpellDetailBody({ spell, entry, sheet, stats, content, labels, dictionary, locale }: SpellDetailBodyProps) {
  const image = entryImage(spell);
  // Whichever spell is open ([SEC-1])
  useSrdPictures('spell-large');
  return (
    <div className="space-y-5">
      <AiStageTag labels={dictionary.assistant} marked={spell.ai} />
      <div className="flex items-center gap-4">
        <SrdAvatar kind="spell" image={image} size="lg" large shape="square" fallback={SCHOOL_ICONS[spell.data.school]} />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-fg">{dictionary.rules.spellSchools[spell.data.school]}</p>
          {image?.credit && <p className="break-words text-2xs text-fg-muted">{image.credit}</p>}
        </div>
      </div>
      <SpellDetails spell={spell} labels={labels} dictionary={dictionary} />
      {entry && <HigherLevels entry={entry} content={content} dictionary={dictionary} locale={locale} characterLevel={sheet.level} levels={slotLevels(playLimits(sheet, content))} abilityModifier={statsFor(entry, stats, sheet)?.modifier ?? 0} />}
      {entry && <SpellSources entry={entry} stats={stats} labels={labels} dictionary={dictionary} itemName={(ref) => labels.entry('item', ref)} />}
    </div>
  );
}
