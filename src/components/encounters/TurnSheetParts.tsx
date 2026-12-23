/**
 * The character sheet's Actions tab in an encounter's turn view (plan
 * 20261215_plan_encounter_gui.md, G2): limited uses with their rings, as on
 * the sheet (`ActionsTab` without its weapon cards and standard actions; the
 * encounter's panel attacks and takes those, S2). Spending a use changes the
 * same play state as the sheet.
 */
import { useMemo } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { createRulesLabels } from '../character/labels';
import ActionsTab from '../character/sheet/ActionsTab';
import type { OwnPlay } from './CharacterLink';

interface TurnSheetPartsProps {
  dictionary: TranslationDictionary;
  lang: string;
  name: string;
  derived: DerivedSheet;
  /** The character's play state, once its link opened it */
  play: OwnPlay | undefined;
}

export default function TurnSheetParts({ dictionary, lang, name, derived, play }: TurnSheetPartsProps) {
  const labels = useMemo(() => createRulesLabels(dictionary, lang, derived.content), [dictionary, lang, derived.content]);
  return (
    <section className="space-y-2" aria-label={`${dictionary.encounters.run.sheetParts} · ${name}`}>
      <ActionsTab
        sheet={derived.sheet}
        content={derived.content}
        labels={labels}
        dictionary={dictionary}
        attacks={false}
        {...(play ? { play: { state: play.state, limits: play.limits, onChange: play.update } } : {})}
      />
    </section>
  );
}
