/**
 * Numbers of a campaign spell's card (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, E, phase M5): attack or
 * saving throw, damage, healing, conditions and more dice with higher spell
 * slots. Without them the numbers come from the spell's own text
 * (`campaignSpellFacts`); the field says what it found there and starts with it.
 */
import Button from '../../base/Button';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/vocabulary';
import { blankSpellFacts, spellFactsForm, type SpellFactsForm } from '../../../lib/campaignContent/drafts';
import { localDice } from '../../../lib/play/dice';
import { campaignSpellFacts } from '../../../lib/rules/srd521/freeSpellText';
import type { SpellFacts } from '../../../lib/rules/srd521/spellFacts';
import { ABILITIES, CONDITIONS, DAMAGE_TYPES, type Ability, type DamageType } from '../../../lib/srd/schema';
import { formatMessage } from '../../../lib/ui/format';
import CheckboxGroup from './CheckboxGroup';
import { BoxRow, FieldPart, RowSurface } from './FormParts';

const ROLLS = ['none', 'melee', 'ranged', 'save'] as const;
/** Spells deal at most two kinds of damage (Ice Storm, Flame Strike) */
const MAX_DAMAGE_PARTS = 2;

interface SpellFactsFieldsProps {
  facts: SpellFactsForm | null;
  /** The campaign spell's own text; missing for SRD spells */
  text?: string;
  onChange: (facts: SpellFactsForm | null) => void;
  dictionary: TranslationDictionary;
}

/** What the text names, as the fight will use it */
function foundIn(read: SpellFacts, dictionary: TranslationDictionary): string[] {
  const t = dictionary.contentWizard.spell.facts;
  const dice = (value: string) => localDice(value, dictionary.characters.rolls);
  return [
    read.attack ? t.rolls[read.attack] : null,
    read.save && !read.attack ? `${t.saveAbility}: ${dictionary.rules.abilities[read.save]}` : null,
    ...read.damage.map((part) => `${t.targets.damage}: ${[dice(part.dice), part.type ? dictionary.vocabulary.damageTypes[part.type] : null].filter(Boolean).join(' ')}`),
    read.save && read.half ? t.half : null,
    read.heal ? `${t.targets.healing}: ${dice(read.heal.dice)}` : null,
  ].filter((value): value is string => value !== null);
}

export default function SpellFactsFields({ facts, text, onChange, dictionary }: SpellFactsFieldsProps) {
  const t = dictionary.contentWizard.spell.facts;
  const damageTypes = dictionary.vocabulary.damageTypes;
  const set = (patch: Partial<SpellFactsForm>) => facts && onChange({ ...facts, ...patch });
  const read = !facts && text?.trim() ? campaignSpellFacts(text) : null;
  const found = read ? foundIn(read, dictionary) : [];
  return (
    <FieldPart title={t.title} hint={t.hint}>
      <RowSurface>
        <Toggle checked={facts !== null} onChange={(on) => onChange(on ? (read && found.length > 0 ? spellFactsForm(read) : blankSpellFacts()) : null)} label={t.toggle} />
      </RowSurface>
      {read && <p className="text-xs text-fg-secondary">{found.length > 0 ? formatMessage(t.found, { list: found.join(', ') }) : t.foundNothing}</p>}
      {facts && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label={t.roll} value={facts.roll} options={ROLLS.map((value) => ({ value, label: t.rolls[value] }))} onChange={(roll) => set({ roll })} />
            {facts.roll === 'save' && (
              <SelectField<Ability>
                label={t.saveAbility}
                value={facts.saveAbility}
                options={ABILITIES.map((value) => ({ value, label: dictionary.rules.abilities[value] }))}
                onChange={(saveAbility) => set({ saveAbility })}
              />
            )}
          </div>
          {facts.roll === 'save' && (
            <RowSurface>
              <BoxRow checked={facts.half} onChange={(half) => set({ half })} label={t.half} />
            </RowSurface>
          )}
          <div className="space-y-3">
            {facts.damage.map((part, index) => (
              <div key={index} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-1 sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
                <TextField label={t.damageDice} hint={t.diceHint} value={part.dice} maxLength={5} onChange={(dice) => set({ damage: facts.damage.map((entry, at) => (at === index ? { ...entry, dice: dice.trim().toLowerCase() } : entry)) })} />
                <SelectField<DamageType>
                  label={t.damageType}
                  value={part.type}
                  options={DAMAGE_TYPES.map((value) => ({ value, label: damageTypes[value] }))}
                  onChange={(type) => set({ damage: facts.damage.map((entry, at) => (at === index ? { ...entry, type } : entry)) })}
                />
                <Button type="button" size="sm" variant="ghost" icon="trash" className="justify-self-start sm:mt-8" onClick={() => set({ damage: facts.damage.filter((_, at) => at !== index) })}>
                  {t.removeDamage}
                </Button>
              </div>
            ))}
            {facts.damage.length < MAX_DAMAGE_PARTS && (
              <Button type="button" variant="ghost" icon="plus" onClick={() => set({ damage: [...facts.damage, { dice: '', type: 'fire' }] })}>
                {t.addDamage}
              </Button>
            )}
          </div>
          <RowSurface>
            <BoxRow checked={facts.heal !== null} onChange={(on) => set({ heal: on ? { dice: '', modifier: true } : null })} label={t.heals} />
            {facts.heal && <BoxRow checked={facts.heal.modifier} onChange={(modifier) => facts.heal && set({ heal: { ...facts.heal, modifier } })} label={t.healModifier} />}
          </RowSurface>
          {facts.heal && (
            <div className="sm:w-1/2">
              <TextField label={t.healDice} hint={t.diceHint} value={facts.heal.dice} maxLength={5} onChange={(dice) => facts.heal && set({ heal: { ...facts.heal, dice: dice.trim().toLowerCase() } })} />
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
        </div>
      )}
    </FieldPart>
  );
}
