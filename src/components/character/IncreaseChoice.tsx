/**
 * The increases of the background chosen on the sheet, with the values
 * before and after. Shared by the open points of a sheet and by a request
 * of the DM for the same point.
 */
import { useMemo } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/characterWizard';
import type { ResolvedBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { isIncreaseChoice, type Increases } from '../../lib/rules/srd521/increases';
import DifferenceTable from './DifferenceTable';
import IncreasePicker from './IncreasePicker';
import type { RulesLabels } from './labels';
import { sheetDifferences } from './proposalText';

interface IncreaseChoiceProps {
  resolved: ResolvedBuild;
  content: RulesContent;
  value: Increases;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  onChange: (next: Increases) => void;
}

export default function IncreaseChoice({ resolved, content, value, labels, dictionary, onChange }: IncreaseChoiceProps) {
  const { build } = resolved;
  const allowed = resolved.background?.data.abilityScores ?? [];
  const base = build.abilities?.base ?? null;
  const complete = isIncreaseChoice(value, allowed, base);
  const differences = useMemo(
    () => (complete ? sheetDifferences(deriveCharacterSheet(build, content), deriveCharacterSheet({ ...build, backgroundBonus: value }, content), labels, dictionary) : []),
    [complete, build, content, value, labels, dictionary],
  );
  return (
    <>
      <IncreasePicker allowed={allowed} value={value} base={base} labels={labels} t={dictionary.characterWizard.abilitiesStep} onChange={onChange} />
      <DifferenceTable differences={differences} t={dictionary.proposals} />
    </>
  );
}
