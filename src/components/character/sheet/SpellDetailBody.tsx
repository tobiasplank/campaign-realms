/**
 * What the details of a character's spell show: its values and text first,
 * then what the character's higher slots change and where it comes from. The spellbook of the sheet and the one
 * of a fight open the same. Its picture stands beside the title (`SpellPicture`).
 */
import type { ReactNode } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/aiMark';
import '../../../i18n/parts/characters';
import { playLimits } from '../../../lib/play/state';
import { slotLevels, statsFor, type CastingStats, type SpellbookEntry } from '../../../lib/play/spellbook';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { ContentEntry } from '../../../lib/rules/srd521/types';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { entryImage } from '../../../lib/srd/entryImage';
import { AiStageTag } from '../../campaign/assistant/AiTag';
import type { RulesLabels } from '../labels';
import SpellPicture from '../SpellPicture';
import SpellDetails from '../wizard/SpellDetails';
import { HigherLevels, SpellSources } from './SpellDetailParts';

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
  /** Shows the picture beside the values, where the head has none */
  picture?: boolean;
  /** What it takes to cast the spell, between its values and its text */
  casting?: ReactNode;
}

export default function SpellDetailBody({ spell, entry, sheet, stats, content, labels, dictionary, locale, picture = false, casting }: SpellDetailBodyProps) {
  const image = entryImage(spell);
  return (
    <div className="space-y-5">
      <AiStageTag labels={dictionary.aiMark} marked={spell.ai} />
      <SpellDetails spell={spell} labels={labels} dictionary={dictionary} caster={{ level: sheet.level, modifier: entry ? (statsFor(entry, stats, sheet)?.modifier ?? null) : null }} picture={picture && <SpellPicture spell={spell} />}>
        {casting}
      </SpellDetails>
      {entry && <HigherLevels entry={entry} content={content} dictionary={dictionary} locale={locale} characterLevel={sheet.level} levels={slotLevels(playLimits(sheet, content, null))} abilityModifier={statsFor(entry, stats, sheet)?.modifier ?? 0} />}
      {entry && <SpellSources entry={entry} stats={stats} labels={labels} dictionary={dictionary} itemName={(ref) => labels.entry('item', ref)} />}
      {image?.credit && <p className="break-words text-2xs text-fg-muted">{image.credit}</p>}
    </div>
  );
}
