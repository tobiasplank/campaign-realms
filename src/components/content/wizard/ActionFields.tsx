/**
 * An action of a feature in the mechanics editor (plan
 * 20261222_plan_assistant_gaps.md, section 4): what it costs, what it does,
 * the numbers that kind has and what it spends. The sheet and the fight
 * offer it the same way whatever it comes from.
 */
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/vocabulary';
import { withActionKind, withText, type EditableGrant } from '../../../lib/campaignContent/grantDrafts';
import {
  ABILITIES,
  ACTION_CONDITIONS,
  DAMAGE_TYPES,
  GRANT_ACTION_COSTS,
  GRANT_ACTION_KINDS,
  GRANT_ACTION_ROLLS,
  GRANT_ACTS,
  type Ability,
  type ActionCondition,
  type DamageType,
  type Grant,
} from '../../../lib/srd/schema';
import CheckboxGroup from './CheckboxGroup';
import { BoxRow, RowSurface } from './FormParts';
import AmountField, { type CounterChoice } from './AmountField';

type Action = Extract<EditableGrant, { type: 'action' }>;

interface ActionFieldsProps {
  grant: Action;
  all: readonly Grant[];
  onChange: (grant: Action) => void;
  lang: string;
  dictionary: TranslationDictionary;
  counters?: readonly CounterChoice[];
}

/** Most steps the dice may grow in */
const HIGHER_MAX = 6;

export default function ActionFields({ grant, all, onChange, lang, dictionary, counters = [] }: ActionFieldsProps) {
  const t = dictionary.contentWizard.grants;
  const a = t.action;
  const words = dictionary.vocabulary;
  const abilities = ABILITIES.map((value) => ({ value, label: dictionary.rules.abilities[value] }));
  const uses = all.flatMap((entry) => (entry.type === 'uses' ? [entry] : []));
  const rolls = GRANT_ACTION_ROLLS.includes(grant.does);
  const heals = grant.does === 'heal' || grant.does === 'heal-self';
  // Dice may stay empty where the kind has a number of its own or needs none
  const diceOptional = grant.does === 'save' || grant.does === 'attack' || grant.bonus !== undefined;
  const higher = grant.higher ?? [];

  const setDice = (text: string) => {
    const dice = text.trim().toLowerCase();
    const { dice: _dice, higher: _higher, ...rest } = grant;
    onChange(dice === '' && diceOptional ? rest : { ...rest, dice, ...(grant.higher ? { higher: grant.higher } : {}) });
  };
  const setHigher = (next: { level: number; dice: string }[]) => {
    const { higher: _higher, ...rest } = grant;
    onChange(next.length > 0 ? { ...rest, higher: next } : rest);
  };

  // A counter of a template that the form doesn't know stays selectable
  const counterChoices = grant.counter && !counters.some((entry) => entry.key === grant.counter) ? [...counters, { key: grant.counter, label: grant.counter }] : counters;
  const spends = grant.use !== undefined ? `use:${grant.use}` : grant.counter !== undefined ? `counter:${grant.counter}` : '';
  const setSpends = (value: string) => {
    const { use: _use, counter: _counter, spend, ...rest } = grant;
    if (value === '') onChange(rest);
    else {
      const key = value.slice(value.indexOf(':') + 1);
      onChange({ ...rest, ...(value.startsWith('use:') ? { use: key } : { counter: key }), ...(spend !== undefined ? { spend } : {}) });
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-2xs text-fg-muted">{a.hint}</p>
      <TextField label={a.name} value={grant.name[lang] ?? ''} maxLength={120} onChange={(name) => onChange({ ...grant, name: withText(grant.name, lang, name) })} />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={a.cost}
          value={grant.cost}
          options={GRANT_ACTION_COSTS.filter((value) => grant.does !== 'acts' || value !== 'reaction').map((value) => ({ value, label: a.costs[value] }))}
          onChange={(cost) => onChange({ ...grant, cost })}
        />
        <SelectField label={a.does} value={grant.does} options={GRANT_ACTION_KINDS.map((value) => ({ value, label: a.kinds[value] }))} onChange={(does) => onChange(withActionKind(grant, does))} />
      </div>

      {grant.does === 'acts' && (
        <CheckboxGroup legend={a.acts} values={grant.acts ?? []} options={GRANT_ACTS.map((value) => ({ value, label: dictionary.characters.sheet.actions[value].name }))} onChange={(acts) => onChange({ ...grant, acts })} />
      )}

      {grant.save && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField<Ability> label={a.saveAbility} value={grant.save.ability} options={abilities} onChange={(ability) => grant.save && onChange({ ...grant, save: { ...grant.save, ability } })} />
            <SelectField<Ability> label={t.saveDcAbility} value={grant.save.dc} options={abilities} onChange={(dc) => grant.save && onChange({ ...grant, save: { ...grant.save, dc } })} />
          </div>
          <RowSurface>
            <BoxRow checked={grant.save.half} label={a.half} onChange={(half) => grant.save && onChange({ ...grant, save: { ...grant.save, half } })} />
          </RowSurface>
          <SelectField<ActionCondition | ''>
            label={a.condition}
            value={grant.condition ?? ''}
            options={[{ value: '', label: a.noCondition }, ...ACTION_CONDITIONS.map((value) => ({ value, label: words.conditions[value] }))]}
            onChange={(condition) => {
              const { condition: _old, ...rest } = grant;
              onChange(condition ? { ...rest, condition } : rest);
            }}
          />
        </div>
      )}

      {grant.attack && (
        <div className="space-y-3">
          <SelectField<Ability> label={a.attackAbility} value={grant.attack.ability} options={abilities} onChange={(ability) => grant.attack && onChange({ ...grant, attack: { ...grant.attack, ability } })} />
          <RowSurface>
          <BoxRow checked={grant.attack.ranged === true} label={a.ranged} onChange={(ranged) => grant.attack && onChange({ ...grant, attack: { ability: grant.attack.ability, ...(ranged ? { ranged } : {}) } })} />
          </RowSurface>
        </div>
      )}

      {rolls && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={heals ? a.healDice : a.damageDice} hint={diceOptional ? a.diceOptional : t.diceHint} value={grant.dice ?? ''} maxLength={6} onChange={setDice} />
            {!heals && (
              <SelectField<DamageType | ''>
                label={t.damageType}
                value={grant.damageType ?? ''}
                options={[{ value: '', label: a.noDamageType }, ...DAMAGE_TYPES.map((value) => ({ value, label: words.damageTypes[value] }))]}
                onChange={(damageType) => {
                  const { damageType: _old, ...rest } = grant;
                  onChange(damageType ? { ...rest, damageType } : rest);
                }}
              />
            )}
          </div>
          {grant.dice !== undefined && (
            <fieldset className="space-y-2">
              <legend className="realm-field-label">{a.higher}</legend>
              {higher.map((step, index) => (
                <div key={index} className="flex flex-wrap items-end gap-3">
                  <NumberField label={t.from} value={step.level} min={2} max={20} onChange={(level) => level !== null && setHigher(higher.map((entry, at) => (at === index ? { ...entry, level } : entry)))} />
                  <TextField label={t.dice} value={step.dice} maxLength={6} onChange={(dice) => setHigher(higher.map((entry, at) => (at === index ? { ...entry, dice: dice.trim().toLowerCase() } : entry)))} />
                  <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => setHigher(higher.filter((_, at) => at !== index))}>
                    {t.remove}
                  </Button>
                </div>
              ))}
              {higher.length < HIGHER_MAX && (
                <Button type="button" variant="ghost" icon="plus" onClick={() => setHigher([...higher, { level: Math.min(20, (higher.at(-1)?.level ?? 0) + 5), dice: higher.at(-1)?.dice ?? grant.dice ?? '' }])}>
                  {a.addHigher}
                </Button>
              )}
            </fieldset>
          )}
          <RowSurface>
          <BoxRow
            checked={grant.bonus !== undefined}
            label={a.withBonus}
            onChange={(on) => {
              const { bonus: _old, ...rest } = grant;
              onChange(on ? { ...rest, bonus: { ability: grant.attack?.ability ?? grant.save?.dc ?? 'con' } } : { ...rest, ...(rest.dice === undefined && grant.does !== 'save' && grant.does !== 'attack' ? { dice: '1d6' } : {}) });
            }}
          />
          </RowSurface>
          {grant.bonus !== undefined && <AmountField amount={grant.bonus} onChange={(bonus) => onChange({ ...grant, bonus })} labels={{ ...t, abilityHint: a.bonusHint }} dictionary={dictionary} />}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={a.spends}
          value={spends}
          hint={uses.length === 0 && counterChoices.length === 0 ? a.spendsHint : undefined}
          options={[
            { value: '', label: a.spendsNothing },
            ...uses.map((entry) => ({ value: `use:${entry.key}`, label: entry.name[lang] || entry.key })),
            ...counterChoices.map((entry) => ({ value: `counter:${entry.key}`, label: entry.label })),
          ]}
          onChange={setSpends}
        />
        {spends !== '' && grant.does !== 'heal-pool' && (
          <NumberField
            label={a.spend}
            value={grant.spend ?? 1}
            min={1}
            max={20}
            onChange={(spend) => {
              const { spend: _old, ...rest } = grant;
              if (spend !== null) onChange(spend > 1 ? { ...rest, spend } : rest);
            }}
          />
        )}
      </div>
    </div>
  );
}
