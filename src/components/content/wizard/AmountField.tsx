/**
 * The number a mechanic gives (`Amount`: plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, A2), shared by the
 * mechanics editor and its action fields.
 */
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import { ABILITIES, type Ability, type Amount } from '../../../lib/srd/schema';

type Labels = TranslationDictionary['contentWizard']['grants'];

/** A counter of the class with uses that come back (Focus Points, Channel Divinity) */
export interface CounterChoice {
  key: string;
  label: string;
}

const AMOUNT_KINDS = ['fixed', 'proficiency', 'perLevel', 'ability'] as const;
type AmountKind = (typeof AMOUNT_KINDS)[number];

const amountKind = (amount: Amount): AmountKind =>
  typeof amount === 'number' ? 'fixed' : amount === 'proficiency' ? 'proficiency' : 'perLevel' in amount ? 'perLevel' : 'ability';

/** Fixed number, Proficiency Bonus, per character level or an ability modifier */
export default function AmountField({ amount, onChange, labels, dictionary }: { amount: Amount; onChange: (amount: Amount) => void; labels: Labels; dictionary: TranslationDictionary }) {
  const kind = amountKind(amount);
  const change = (next: AmountKind) => {
    if (next === 'fixed') onChange(1);
    else if (next === 'proficiency') onChange('proficiency');
    else if (next === 'perLevel') onChange({ perLevel: 1 });
    else onChange({ ability: 'con' });
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <SelectField label={labels.amount} value={kind} options={AMOUNT_KINDS.map((value) => ({ value, label: labels.amountKinds[value] }))} onChange={change} />
      {typeof amount === 'number' && <NumberField label={labels.value} value={amount} min={1} max={100} onChange={(value) => value !== null && onChange(value)} />}
      {typeof amount === 'object' && 'perLevel' in amount && (
        <NumberField label={labels.perLevel} value={amount.perLevel} min={1} max={10} onChange={(value) => value !== null && onChange({ perLevel: value })} />
      )}
      {typeof amount === 'object' && 'ability' in amount && (
        <SelectField<Ability>
          label={labels.ability}
          value={amount.ability}
          options={ABILITIES.map((value) => ({ value, label: dictionary.rules.abilities[value] }))}
          onChange={(ability) => onChange({ ...amount, ability })}
          hint={labels.abilityHint}
        />
      )}
    </div>
  );
}
