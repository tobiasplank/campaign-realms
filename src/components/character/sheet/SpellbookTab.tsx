/**
 * "Spellbook" tab (only for spellcasters): spell slots and Pact Magic slots
 * as pips when the character is playable, save DC and spell attack per
 * class, and the spell lists; a spell name opens its full text.
 */
import { useCallback, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { setSpentPact, setSpentSlots, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { formatMessage } from '../../../lib/ui/format';
import { Uses } from '../../play/PlayPanel';
import type { Roller } from '../../play/useRoller';
import { SpellcastingSection } from '../CharacterSheetView';
import { SpellDetails, spellLevelLabel } from '../wizard/SpellPicker';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';

interface SpellbookTabProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  roller?: Roller;
  play?: { state: CharacterPlayState; limits: PlayLimits; onChange: (next: CharacterPlayState) => void };
}

function SpellSlots({ play, dictionary }: { play: NonNullable<SpellbookTabProps['play']>; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.play;
  const { state, limits, onChange } = play;
  const visible = useSearchFilter();
  const rows = limits.slots
    .map((count, index) => ({ level: index + 1, count }))
    .filter((row) => row.count > 0 && visible(searchId.slot(row.level)));
  const pact = limits.pact && visible(searchId.pact) ? limits.pact : null;
  if (rows.length === 0 && !pact) return null;
  return (
    <section>
      <h3 className="font-serif font-bold text-heading mb-2">{dictionary.characters.sheet.spellSlots}</h3>
      <ul className="space-y-2">
        {rows.map(({ level, count }) => {
          const name = formatMessage(t.slotLevel, { level });
          return (
            <li key={level} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-fg font-semibold">
                {name}
                <SearchAlias id={searchId.slot(level)} />
              </span>
              <Uses name={name} count={count} spent={state.spentSlots[level - 1] ?? 0} onSpent={(spent) => onChange(setSpentSlots(state, limits, level, spent))} t={t} />
            </li>
          );
        })}
        {pact && (
          <li className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-fg font-semibold">
              {formatMessage(t.pactSlots, { level: pact.level })}
              <SearchAlias id={searchId.pact} />
            </span>
            <Uses
              name={formatMessage(t.pactSlots, { level: pact.level })}
              count={pact.count}
              spent={state.spentPact}
              onSpent={(spent) => onChange(setSpentPact(state, limits, spent))}
              t={t}
            />
          </li>
        )}
      </ul>
    </section>
  );
}

export default function SpellbookTab({ sheet, content, labels, dictionary, roller, play }: SpellbookTabProps) {
  const [detailRef, setDetailRef] = useState<string | null>(null);
  const close = useCallback(() => setDetailRef(null), []);
  const spell = detailRef ? content.get('spell', detailRef) : null;
  const shows = useSearchModule();
  return (
    <div className="space-y-6">
      {play && shows('slots') && <SpellSlots play={play} dictionary={dictionary} />}
      {shows('spellcasting') && <SpellcastingSection
        sheet={sheet}
        content={content}
        labels={labels}
        dictionary={dictionary}
        heading="font-serif font-bold text-heading mb-2"
        roller={roller}
        onSpellDetails={setDetailRef}
        hideSlots={play !== undefined}
      />}
      <DetailDrawer
        open={spell !== null}
        title={spell ? labels.text(spell.name) : ''}
        subtitle={spell ? spellLevelLabel(spell.data.level, dictionary) : undefined}
        onClose={close}
        closeLabel={dictionary.ui.close}
      >
        {spell && <SpellDetails spell={spell} labels={labels} dictionary={dictionary} />}
      </DetailDrawer>
    </div>
  );
}
