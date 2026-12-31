/** Full spell text for the detail drawer, with what the spell does as short lines (SpellPicker.tsx, the sheet and fights) */
import type { ReactNode } from 'react';
import { EntryNotice } from '../../content/SrdNotice';
import RulesText from '../../base/RulesText';
import { withoutMarks } from '../../../lib/campaignContent/shownText';
import { formatMessage } from '../../../lib/ui/format';
import type { ContentEntry } from '../../../lib/rules/srd521/types';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import { spellEffectFacts } from '../../content/valueFacts';
import type { RulesLabels } from '../labels';

export default function SpellDetails({ spell, labels, dictionary, caster, picture, children }: { spell: ContentEntry<'spell'>; labels: RulesLabels; dictionary: TranslationDictionary; caster?: Parameters<typeof spellEffectFacts>[2]; /** Beside the values */ picture?: ReactNode; /** Between the values and the text */ children?: ReactNode }) {
  const t = dictionary.characterWizard.spellPicker;
  const data = spell.data;
  const components = data.components.join(', ') + (data.material ? ` (${labels.text(data.material)})` : '');
  const facts: Array<[string, string]> = [
    [t.castingTime, withoutMarks(labels.text(data.castingTime))],
    [t.range, labels.text(data.range)],
    [t.duration, labels.text(data.duration)],
    ...spellEffectFacts(spell, dictionary, caster),
  ];
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-4">
        {picture && <span data-spell-picture="">{picture}</span>}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1 text-sm">
          {facts.map(([term, value]) => (
            <div key={term} className="contents">
              <dt className="text-fg-secondary">{term}</dt>
              <dd className="font-semibold text-fg">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {children}
      <p className="text-2xs text-fg-muted">{formatMessage(t.components, { components })}</p>
      <RulesText text={labels.text(spell.description)} />
      <EntryNotice dictionary={dictionary} entry={spell} />
    </div>
  );
}

