/**
 * Mechanics of one feature in the content wizard (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, B, phase M3): limited
 * uses, Advantage or Disadvantage, saving throw proficiencies, senses,
 * resistances, hit points, temporary hit points and drawbacks, each with an
 * optional level range. Grants of other types (from a template) are kept
 * unchanged and only counted.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import { blankGrant, EDITABLE_GRANTS, isEditableGrant, usesKey, withText, type EditableGrant, type EditableGrantType } from '../../../lib/campaignContent/grantDrafts';
import {
  ABILITIES,
  CONDITIONS,
  COUNTER_RECHARGES,
  DAMAGE_TYPES,
  ROLL_MODE_KINDS,
  ROLL_TARGETS,
  SENSES,
  SKILLS,
  TEMP_HP_RESTS,
  type Ability,
  type Amount,
  type DamageType,
  type Grant,
  type LevelScope,
} from '../../../lib/srd/schema';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import CheckboxGroup from './CheckboxGroup';

type Labels = TranslationDictionary['contentWizard']['grants'];

interface GrantEditorProps {
  grants: readonly Grant[];
  onChange: (grants: Grant[]) => void;
  /** Language of the form's texts */
  lang: string;
  dictionary: TranslationDictionary;
}

const AMOUNT_KINDS = ['fixed', 'proficiency', 'perLevel', 'ability'] as const;
type AmountKind = (typeof AMOUNT_KINDS)[number];

const amountKind = (amount: Amount): AmountKind =>
  typeof amount === 'number' ? 'fixed' : amount === 'proficiency' ? 'proficiency' : 'perLevel' in amount ? 'perLevel' : 'ability';

/** Fixed number, Proficiency Bonus, per character level or an ability modifier */
function AmountField({ amount, onChange, labels, dictionary }: { amount: Amount; onChange: (amount: Amount) => void; labels: Labels; dictionary: TranslationDictionary }) {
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

/** "From level" and "To level"; both empty: every level */
function ScopeFields({ at, onChange, labels }: { at: LevelScope | undefined; onChange: (at: LevelScope | undefined) => void; labels: Labels }) {
  const set = (patch: LevelScope) => {
    const next = { ...(at ?? {}), ...patch };
    const clean: LevelScope = { ...(next.from !== undefined ? { from: next.from } : {}), ...(next.to !== undefined ? { to: next.to } : {}) };
    onChange(Object.keys(clean).length > 0 ? clean : undefined);
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <NumberField label={labels.from} value={at?.from ?? null} min={1} max={20} optional hint={labels.scopeHint} onChange={(from) => set({ from: from ?? undefined })} />
      <NumberField label={labels.to} value={at?.to ?? null} min={1} max={20} optional onChange={(to) => set({ to: to ?? undefined })} />
    </div>
  );
}

function GrantFields({
  grant,
  all,
  onChange,
  lang,
  dictionary,
}: {
  grant: EditableGrant;
  all: readonly Grant[];
  onChange: (grant: EditableGrant) => void;
  lang: string;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.contentWizard.grants;
  const abilities = ABILITIES.map((value) => ({ value, label: dictionary.rules.abilities[value] }));
  switch (grant.type) {
    case 'uses':
      return (
        <div className="space-y-3">
          <TextField
            label={t.usesName}
            value={grant.name[lang] ?? ''}
            maxLength={120}
            onChange={(name) => {
              // A new counter takes its key from the name; stored keys stay so spent uses keep counting
              const fresh = !grant.name[lang]?.trim() || grant.key === usesKey(all, grant.name[lang] ?? '', grant.key);
              onChange({ ...grant, name: withText(grant.name, lang, name), key: fresh ? usesKey(all, name, grant.key) : grant.key });
            }}
          />
          <AmountField amount={grant.amount} onChange={(amount) => onChange({ ...grant, amount })} labels={t} dictionary={dictionary} />
          <SelectField label={t.recharge} value={grant.recharge} options={COUNTER_RECHARGES.map((value) => ({ value, label: t.recharges[value] }))} onChange={(recharge) => onChange({ ...grant, recharge })} />
        </div>
      );
    case 'roll-mode': {
      const saveBy = grant.against ? 'conditions' : 'abilities';
      return (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label={t.mode} value={grant.mode} options={ROLL_MODE_KINDS.map((value) => ({ value, label: t.modes[value] }))} onChange={(mode) => onChange({ ...grant, mode })} />
            <SelectField
              label={t.on}
              value={grant.on}
              options={ROLL_TARGETS.map((value) => ({ value, label: t.targets[value] }))}
              onChange={(on) => onChange({ type: grant.type, mode: grant.mode, on, ...(on === 'skill' ? { skills: [] } : on === 'save' ? { abilities: [] } : {}), ...(grant.at ? { at: grant.at } : {}) })}
            />
          </div>
          {grant.on === 'skill' && (
            <CheckboxGroup
              legend={t.skills}
              values={grant.skills ?? []}
              options={SKILLS.map((value) => ({ value, label: dictionary.rules.skills[value] })).sort((a, b) => compareLabels(a.label, b.label))}
              onChange={(skills) => onChange({ ...grant, skills })}
            />
          )}
          {grant.on === 'save' && (
            <>
              <SelectField
                label={t.saveBy}
                value={saveBy}
                options={[
                  { value: 'abilities', label: t.saveAbilities },
                  { value: 'conditions', label: t.saveConditions },
                ]}
                onChange={(by) => onChange({ type: grant.type, mode: grant.mode, on: grant.on, ...(by === 'conditions' ? { against: [] } : { abilities: [] }), ...(grant.at ? { at: grant.at } : {}) })}
                hint={saveBy === 'conditions' ? t.saveConditionsHint : undefined}
              />
              {saveBy === 'abilities' ? (
                <CheckboxGroup legend={t.abilities} values={grant.abilities ?? []} options={abilities} onChange={(list) => onChange({ ...grant, abilities: list })} />
              ) : (
                <CheckboxGroup
                  legend={t.conditions}
                  values={grant.against ?? []}
                  options={CONDITIONS.map((value) => ({ value, label: dictionary.contentWizard.vocabulary.conditions[value] }))}
                  onChange={(against) => onChange({ ...grant, against })}
                />
              )}
            </>
          )}
        </div>
      );
    }
    case 'save-proficiency':
      return <CheckboxGroup legend={t.abilities} values={grant.abilities} options={abilities} onChange={(list) => onChange({ ...grant, abilities: list })} />;
    case 'sense':
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label={t.sense} value={grant.sense} options={SENSES.map((value) => ({ value, label: t.senses[value] }))} onChange={(sense) => onChange({ ...grant, sense })} />
          <NumberField label={t.range} value={grant.range} min={5} max={300} step={5} onChange={(range) => range !== null && onChange({ ...grant, range })} />
        </div>
      );
    case 'resistance':
      return (
        <CheckboxGroup
          legend={t.damageTypes}
          values={grant.damageTypes}
          options={DAMAGE_TYPES.map((value) => ({ value, label: dictionary.contentWizard.vocabulary.damageTypes[value] }))}
          onChange={(damageTypes) => onChange({ ...grant, damageTypes })}
        />
      );
    case 'hit-points':
      return (
        <AmountField
          amount={grant.amount ?? { perLevel: grant.perLevel ?? 1 }}
          onChange={(amount) => onChange({ type: grant.type, amount, ...(grant.at ? { at: grant.at } : {}) })}
          labels={t}
          dictionary={dictionary}
        />
      );
    case 'temp-hit-points': {
      const uses = all.flatMap((entry) => (entry.type === 'uses' ? [entry] : []));
      const when = grant.use !== undefined ? 'use' : (grant.rest ?? 'long');
      return (
        <div className="space-y-3">
          <AmountField amount={grant.amount} onChange={(amount) => onChange({ ...grant, amount })} labels={t} dictionary={dictionary} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label={t.when}
              value={when}
              options={[...TEMP_HP_RESTS.map((value) => ({ value, label: t.whens[value] })), ...(uses.length > 0 ? [{ value: 'use' as const, label: t.whens.use }] : [])]}
              onChange={(next) =>
                onChange({ type: grant.type, amount: grant.amount, ...(next === 'use' ? { use: uses[0]?.key ?? '' } : { rest: next }), ...(grant.at ? { at: grant.at } : {}) })
              }
            />
            {grant.use !== undefined && (
              <SelectField
                label={t.useOf}
                value={grant.use}
                options={uses.map((entry) => ({ value: entry.key, label: entry.name[lang] || entry.key }))}
                onChange={(use) => onChange({ ...grant, use })}
              />
            )}
          </div>
        </div>
      );
    }
    case 'extra-damage':
      return (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem_minmax(0,1fr)]">
            <TextField label={t.damageName} value={grant.name[lang] ?? ''} maxLength={120} onChange={(name) => onChange({ ...grant, name: withText(grant.name, lang, name) })} />
            <TextField label={t.dice} hint={t.diceHint} value={grant.dice} maxLength={6} onChange={(dice) => onChange({ ...grant, dice: dice.trim().toLowerCase() })} />
            <SelectField<DamageType>
              label={t.damageType}
              value={grant.damageType}
              options={DAMAGE_TYPES.map((value) => ({ value, label: dictionary.contentWizard.vocabulary.damageTypes[value] }))}
              onChange={(damageType) => onChange({ ...grant, damageType })}
            />
          </div>
          <TextField
            label={t.damageWhen}
            hint={t.damageWhenHint}
            value={grant.when?.[lang] ?? ''}
            maxLength={500}
            onChange={(when) => {
              const { when: _old, ...rest } = grant;
              onChange(when.trim() ? { ...rest, when: withText(grant.when, lang, when) } : rest);
            }}
          />
          <Checkbox checked={grant.oncePerTurn === true} label={t.oncePerTurn} onChange={(once) => onChange({ ...grant, oncePerTurn: once })} />
        </div>
      );
    case 'spell-slots':
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField label={t.slotLevel} value={grant.level} min={1} max={9} onChange={(level) => level !== null && onChange({ ...grant, level })} />
          <NumberField label={t.slotCount} hint={t.slotHint} value={grant.count} min={1} max={4} onChange={(count) => count !== null && onChange({ ...grant, count })} />
        </div>
      );
    case 'save-dc':
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t.saveDcName} hint={t.saveDcHint} value={grant.name[lang] ?? ''} maxLength={120} onChange={(name) => onChange({ ...grant, name: withText(grant.name, lang, name) })} />
          <SelectField<Ability>
            label={t.saveDcAbility}
            value={grant.ability}
            options={ABILITIES.map((value) => ({ value, label: dictionary.rules.abilities[value] }))}
            onChange={(ability) => onChange({ ...grant, ability })}
          />
        </div>
      );
    case 'drawback':
      return <TextField label={t.drawbackText} value={grant.text[lang] ?? ''} rows={3} maxLength={2000} onChange={(text) => onChange({ ...grant, text: withText(grant.text, lang, text) })} />;
  }
}

export default function GrantEditor({ grants, onChange, lang, dictionary }: GrantEditorProps) {
  const t = dictionary.contentWizard.grants;
  const [adding, setAdding] = useState<EditableGrantType>('uses');
  const kept = grants.filter((grant) => !isEditableGrant(grant)).length;
  const set = (index: number, next: Grant) => onChange(grants.map((grant, at) => (at === index ? next : grant)));
  const remove = (index: number) => {
    const removed = grants[index];
    // Temporary hit points that spent the removed uses go back to a Long Rest
    onChange(
      grants
        .filter((_, at) => at !== index)
        .map((grant) => (removed.type === 'uses' && grant.type === 'temp-hit-points' && grant.use === removed.key ? { type: grant.type, amount: grant.amount, rest: 'long' as const, ...(grant.at ? { at: grant.at } : {}) } : grant)),
    );
  };
  return (
    <fieldset className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-3">
      <legend className="px-1 text-sm font-medium text-fg">{t.heading}</legend>
      <p className="text-2xs text-fg-faint">{t.hint}</p>
      {kept > 0 && <p className="text-2xs text-fg-muted">{formatMessage(t.kept, { count: kept })}</p>}
      <ol className="space-y-3">
        {grants.map((grant, index) =>
          isEditableGrant(grant) ? (
            <li key={index} className="space-y-3 rounded-lg border border-line-subtle bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-fg">{t.types[grant.type]}</p>
                <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => remove(index)}>
                  {t.remove}
                </Button>
              </div>
              <GrantFields grant={grant} all={grants} onChange={(next) => set(index, next)} lang={lang} dictionary={dictionary} />
              <ScopeFields at={grant.at} onChange={(at) => set(index, { ...grant, at } as EditableGrant)} labels={t} />
            </li>
          ) : null,
        )}
      </ol>
      {/* A native select: a menu would be cut off by the wizard's scrolling panel */}
      <div className="flex flex-wrap items-end gap-2">
        <SelectField<EditableGrantType> label={t.type} value={adding} options={EDITABLE_GRANTS.map((type) => ({ value: type, label: t.types[type] }))} onChange={setAdding} />
        <Button type="button" size="sm" variant="secondary" icon="plus" onClick={() => onChange([...grants, blankGrant(adding, grants, lang)])}>
          {t.add}
        </Button>
      </div>
    </fieldset>
  );
}
