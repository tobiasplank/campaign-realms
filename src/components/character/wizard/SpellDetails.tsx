/** Full spell text for the detail drawer, with what the spell does as short lines (SpellPicker.tsx, the sheet and fights) */
import { EntryNotice } from '../../content/SrdNotice';
import RulesText from '../../base/RulesText';
import { formatMessage } from '../../../lib/ui/format';
import type { ContentEntry } from '../../../lib/rules/srd521/types';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import { spellEffectFacts } from '../../content/valueFacts';
import type { RulesLabels } from '../labels';

export default function SpellDetails({ spell, labels, dictionary, caster }: { spell: ContentEntry<'spell'>; labels: RulesLabels; dictionary: TranslationDictionary; caster?: Parameters<typeof spellEffectFacts>[2] }) {
  const t = dictionary.characterWizard.spellPicker;
  const data = spell.data;
  const components = data.components.join(', ') + (data.material ? ` (${labels.text(data.material)})` : '');
  const facts: Array<[string, string]> = [
    [t.castingTime, labels.text(data.castingTime)],
    [t.range, labels.text(data.range)],
    [t.duration, labels.text(data.duration)],
    ...spellEffectFacts(spell, dictionary, caster),
  ];
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3">
        {facts.map(([term, value]) => (
          <div key={term} className="rounded-lg border border-line-subtle bg-surface-sunken px-3 py-2">
            <dt className="text-2xs uppercase tracking-wide text-fg-muted">{term}</dt>
            <dd className="text-xs font-semibold text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-2xs text-fg-muted">{formatMessage(t.components, { components })}</p>
      <RulesText text={labels.text(spell.description)} />
      <EntryNotice dictionary={dictionary} entry={spell} />
    </div>
  );
}

