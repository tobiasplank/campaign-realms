/**
 * Numbers of a campaign spell's card (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, E, phase M5): attack or
 * saving throw, damage, healing, conditions and more dice with higher spell
 * slots. Without them the card reads its numbers from the English rules
 * text; with them, spells written in any language get numbers.
 */
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/vocabulary';
import { blankSpellFacts, type SpellFactsForm } from '../../../lib/campaignContent/drafts';
import { ABILITIES, CONDITIONS, DAMAGE_TYPES, type Ability, type DamageType } from '../../../lib/srd/schema';
import CheckboxGroup from './CheckboxGroup';

const ROLLS = ['none', 'melee', 'ranged', 'save'] as const;
/** Spells deal at most two kinds of damage (Ice Storm, Flame Strike) */
const MAX_DAMAGE_PARTS = 2;

interface SpellFactsFieldsProps {
  facts: SpellFactsForm | null;
  onChange: (facts: SpellFactsForm | null) => void;
  dictionary: TranslationDictionary;
}

export default function SpellFactsFields({ facts, onChange, dictionary }: SpellFactsFieldsProps) {
  const t = dictionary.contentWizard.spell.facts;
  const damageTypes = dictionary.vocabulary.damageTypes;
  const set = (patch: Partial<SpellFactsForm>) => facts && onChange({ ...facts, ...patch });
  return (
    <fieldset className="space-y-4 border-t border-line-subtle pt-4">
      <legend className="sr-only">{t.title}</legend>
      <Toggle checked={facts !== null} onChange={(on) => onChange(on ? blankSpellFacts() : null)} label={t.title} description={t.hint} />
      {facts && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <SelectField label={t.roll} value={facts.roll} options={ROLLS.map((value) => ({ value, label: t.rolls[value] }))} onChange={(roll) => set({ roll })} />
            {facts.roll === 'save' && (
              <SelectField<Ability>
                label={t.saveAbility}
                value={facts.saveAbility}
                options={ABILITIES.map((value) => ({ value, label: dictionary.rules.abilities[value] }))}
                onChange={(saveAbility) => set({ saveAbility })}
              />
            )}
            {facts.roll === 'save' && <Checkbox checked={facts.half} onChange={(half) => set({ half })} label={t.half} className="self-end" />}
          </div>
          <div className="space-y-3">
            {facts.damage.map((part, index) => (
              <div key={index} className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-end">
                <TextField label={t.damageDice} hint={t.diceHint} value={part.dice} maxLength={5} onChange={(dice) => set({ damage: facts.damage.map((entry, at) => (at === index ? { ...entry, dice: dice.trim().toLowerCase() } : entry)) })} />
                <SelectField<DamageType>
                  label={t.damageType}
                  value={part.type}
                  options={DAMAGE_TYPES.map((value) => ({ value, label: damageTypes[value] }))}
                  onChange={(type) => set({ damage: facts.damage.map((entry, at) => (at === index ? { ...entry, type } : entry)) })}
                />
                <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => set({ damage: facts.damage.filter((_, at) => at !== index) })}>
                  {t.removeDamage}
                </Button>
              </div>
            ))}
            {facts.damage.length < MAX_DAMAGE_PARTS && (
              <Button type="button" size="sm" variant="secondary" icon="plus" onClick={() => set({ damage: [...facts.damage, { dice: '', type: 'fire' }] })}>
                {t.addDamage}
              </Button>
            )}
          </div>
          <Checkbox checked={facts.heal !== null} onChange={(on) => set({ heal: on ? { dice: '', modifier: true } : null })} label={t.heals} />
          {facts.heal && (
            <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-end">
              <TextField label={t.healDice} hint={t.diceHint} value={facts.heal.dice} maxLength={5} onChange={(dice) => facts.heal && set({ heal: { ...facts.heal, dice: dice.trim().toLowerCase() } })} />
              <Checkbox checked={facts.heal.modifier} onChange={(modifier) => facts.heal && set({ heal: { ...facts.heal, modifier } })} label={t.healModifier} />
            </div>
          )}
          <CheckboxGroup
            legend={t.conditions}
            values={facts.conditions}
            options={CONDITIONS.map((value) => ({ value, label: dictionary.vocabulary.conditions[value] }))}
            onChange={(conditions) => set({ conditions })}
          />
          <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <TextField label={t.higherDice} hint={t.higherHint} value={facts.higherDice} maxLength={5} onChange={(higherDice) => set({ higherDice: higherDice.trim().toLowerCase() })} />
            <SelectField
              label={t.higherTarget}
              value={facts.higherTarget}
              options={[
                { value: 'damage', label: t.targets.damage },
                { value: 'healing', label: t.targets.healing },
              ]}
              onChange={(higherTarget) => set({ higherTarget })}
            />
          </div>
        </>
      )}
    </fieldset>
  );
}
