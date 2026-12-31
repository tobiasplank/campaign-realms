/**
 * Form parts of character options (phase 10.5): features, classes,
 * subclasses, species, backgrounds and feats
 * (src/lib/campaignContent/optionDrafts.ts).
 */
import { useEffect, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ChoiceRows from '../../base/ChoiceRows';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/vocabulary';
import { formatMessage } from '../../../lib/ui/format';
import { FEAT_CATEGORIES, localize } from '../../../lib/srd/content';
import { ABILITIES, ARMOR_TRAINING, CREATURE_TYPES, SIZES, SKILLS, WEAPON_CATEGORIES, type Ability, type ClassCounter } from '../../../lib/srd/schema';
import {
  blankFeature,
  gearProblem,
  HIT_DICE,
  incompleteFeature,
  MAX_DIALECTS,
  parseLevels,
  type BackgroundForm,
  type ClassForm,
  type FeatForm,
  type FeatureForm,
  type LanguageForm,
  type SpeciesForm,
  type SubclassForm,
  type SlotTable,
} from '../../../lib/campaignContent/optionDrafts';
import { gearProblemText, ToolProficiencyFields, type GearChoices } from './GearFields';
import { compareLabels } from '../../../lib/ui/collate';
import CheckboxGroup from './CheckboxGroup';
import { BoxRow, EditRows, FieldPart, mechanicsLine, RowSurface, Segments } from './FormParts';
import type { CounterChoice } from './AmountField';
import type { GiftChoices } from './GrantEditor';
import GrantEditor from './LateGrantEditor';
import { grantProblem, traitChoiceProblem } from '../../../lib/campaignContent/grantDrafts';
import TraitChoiceFields from './TraitChoiceFields';

interface FieldsProps<T> {
  form: T;
  onChange: (patch: Partial<T>) => void;
  dictionary: TranslationDictionary;
}

/** Text field for a list of levels ("4, 8, 12"); keeps the typed text until it is valid */
function LevelsField({ label, hint, levels, onChange, error }: { label: string; hint?: string; levels: number[]; onChange: (levels: number[]) => void; error: string }) {
  const [text, setText] = useState(levels.join(', '));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (JSON.stringify(parseLevels(text)) !== JSON.stringify(levels)) setText(levels.join(', '));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only outside changes matter; the typed text is compared, not tracked
  }, [levels]);
  return (
    <TextField
      label={label}
      hint={hint}
      value={text}
      error={invalid ? error : null}
      maxLength={80}
      onChange={(value) => {
        setText(value);
        const parsed = parseLevels(value);
        setInvalid(parsed === null);
        if (parsed) onChange(parsed);
      }}
    />
  );
}

const abilityOptions = (dictionary: TranslationDictionary) => ABILITIES.map((ability) => ({ value: ability, label: dictionary.rules.abilities[ability] }));
const skillOptions = (dictionary: TranslationDictionary) =>
  SKILLS.map((skill) => ({ value: skill, label: dictionary.rules.skills[skill] })).sort((a, b) => compareLabels(a.label, b.label));

// ---------------------------------------------------------------------------
// Features
// ---------------------------------------------------------------------------

/** How a feature list asks for levels */
export type LevelMode = { type: 'none' } | { type: 'single' } | { type: 'multi' } | { type: 'select'; levels: readonly number[] };

interface FeatureListProps {
  features: FeatureForm[];
  onChange: (features: FeatureForm[]) => void;
  levelMode: LevelMode;
  /** Language of the form: shows the mechanics editor (campaign content, plan M3) */
  grantLang?: string;
  /** Species traits: each trait may offer options to choose from (plan M4) */
  traitOptions?: boolean;
  /** The campaign's coins and items, for gifts (plan M6) */
  gifts?: GiftChoices;
  /** Class counters an action may spend (classes and subclasses) */
  counters?: readonly CounterChoice[];
  dictionary: TranslationDictionary;
}

/** The class's counters whose uses come back, as an action may spend them */
export const counterChoices = (counters: readonly ClassCounter[], lang: string): CounterChoice[] =>
  counters.flatMap((counter) => (counter.recharge ? [{ key: counter.key, label: localize(counter.name, lang, ['en']) || counter.key }] : []));

/** What a feature has besides its name: mechanics and options, or only its text */
function featureLine(feature: FeatureForm, dictionary: TranslationDictionary): string {
  const t = dictionary.contentWizard.rows;
  const parts = [mechanicsLine(feature.grants?.length ?? 0, dictionary), feature.choice ? formatMessage(t.options, { count: feature.choice.options.length }) : null].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(', ') : feature.text.trim() ? t.onlyText : t.noText;
}

export function FeatureListFields({ features, onChange, levelMode, grantLang, traitOptions, gifts, counters, dictionary }: FeatureListProps) {
  const t = dictionary.contentWizard.features;
  const set = (index: number, patch: Partial<FeatureForm>) => onChange(features.map((feature, at) => (at === index ? { ...feature, ...patch } : feature)));
  const move = (index: number, by: number) => {
    const next = [...features];
    const [feature] = next.splice(index, 1);
    next.splice(index + by, 0, feature);
    onChange(next);
  };
  const firstLevel = levelMode.type === 'select' ? (levelMode.levels[0] ?? 1) : 1;
  return (
    <div className="space-y-4">
      <p className="max-w-md text-2xs text-fg-secondary">{grantLang ? t.newHintMechanics : t.newHint}</p>
      <EditRows
        label={dictionary.contentWizard.steps.features}
        beside={grantLang !== undefined}
        rows={features.map((feature) => ({
          name: feature.name,
          detail: featureLine(feature, dictionary),
          ...(levelMode.type === 'none' ? {} : { lead: { label: feature.levels.length > 1 ? t.levels : t.level, value: feature.levels.join(', ') } }),
        }))}
        dictionary={dictionary}
        empty={t.empty}
        onAdd={() => onChange([...features, blankFeature(firstLevel)])}
        addLabel={t.add}
        onMove={move}
        onRemove={(index) => onChange(features.filter((_, at) => at !== index))}
        editor={(index) => {
          const feature = features[index];
          return (
            <>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <TextField label={t.name} value={feature.name} onChange={(name) => set(index, { name })} maxLength={200} />
                {levelMode.type === 'single' && (
                  <NumberField label={t.level} value={feature.levels[0] ?? 1} min={1} max={20} onChange={(level) => level !== null && set(index, { levels: [level] })} />
                )}
                {levelMode.type === 'multi' && (
                  <LevelsField label={t.levels} hint={t.levelsHint} levels={feature.levels} error={t.levelsInvalid} onChange={(levels) => set(index, { levels })} />
                )}
                {levelMode.type === 'select' && levelMode.levels.length > 0 && (
                  <SelectField
                    label={t.level}
                    value={String(feature.levels[0] ?? firstLevel)}
                    options={[...new Set([...levelMode.levels, ...feature.levels])].sort((a, b) => a - b).map((level) => ({ value: String(level), label: String(level) }))}
                    onChange={(level) => set(index, { levels: [Number(level)] })}
                  />
                )}
              </div>
              <TextField label={t.text} value={feature.text} onChange={(text) => set(index, { text })} rows={5} maxLength={20000} hint={dictionary.contentWizard.fields.descriptionHint} />
              {grantLang && (
                <GrantEditor
                  grants={feature.grants ?? []}
                  onChange={(grants) => set(index, { grants: grants.length > 0 ? grants : undefined })}
                  lang={grantLang}
                  dictionary={dictionary}
                  gifts={gifts}
                  counters={counters}
                />
              )}
              {grantLang && traitOptions && (
                <TraitChoiceFields choice={feature.choice} onChange={(choice) => set(index, { choice })} lang={grantLang} dictionary={dictionary} gifts={gifts} />
              )}
              {!grantLang && feature.grants && feature.grants.length > 0 && <p className="text-2xs text-fg-muted">{t.mechanicsHint}</p>}
            </>
          );
        }}
      />
    </div>
  );
}

/** Problems of the mechanics of a feature list, translated; null when they can be saved */
export function featureGrantProblem(features: readonly FeatureForm[], lang: string, dictionary: TranslationDictionary): string | null {
  for (const feature of features) {
    const problem = grantProblem(feature.grants ?? [], lang);
    if (problem) return dictionary.contentWizard.grants.problems[problem];
    const options = traitChoiceProblem(feature.choice, lang);
    if (options === 'optionNames') return dictionary.contentWizard.traitOptions.names;
    if (options) return dictionary.contentWizard.grants.problems[options];
  }
  return null;
}

/** Problems of a feature list, translated; null when it can be saved */
export function featureProblem(features: readonly FeatureForm[], dictionary: TranslationDictionary, allowedLevels?: readonly number[]): string | null {
  const t = dictionary.contentWizard.features;
  if (!features.some((feature) => feature.name.trim())) return t.required;
  if (incompleteFeature(features)) return t.incomplete;
  if (allowedLevels && allowedLevels.length > 0 && features.some((feature) => !allowedLevels.includes(feature.levels[0]))) {
    return formatMessage(dictionary.contentWizard.subclass.featureLevelInvalid, { levels: allowedLevels.join(', ') });
  }
  return null;
}

// ---------------------------------------------------------------------------
// Classes
// ---------------------------------------------------------------------------

export function ClassCoreFields({ form, onChange, dictionary }: FieldsProps<ClassForm>) {
  const t = dictionary.contentWizard.class;
  return (
    <div className="space-y-5">
      <SelectField
        label={t.hitDie}
        value={String(form.hitDie)}
        options={HIT_DICE.map((sides) => ({ value: String(sides), label: formatMessage(t.hitDieValue, { sides }) }))}
        onChange={(value) => onChange({ hitDie: Number(value) })}
      />
      <Segments
        label={t.primaryMode}
        value={form.primaryMode}
        onChange={(primaryMode) => onChange({ primaryMode })}
        options={(['any', 'all'] as const).map((value) => ({ value, label: t.primaryModes[value] }))}
      />
      <CheckboxGroup<Ability> legend={t.primaryAbilities} values={form.primaryAbilities} options={abilityOptions(dictionary)} onChange={(primaryAbilities) => onChange({ primaryAbilities })} />
      <CheckboxGroup<Ability> legend={t.savingThrows} values={form.savingThrows} options={abilityOptions(dictionary)} onChange={(savingThrows) => onChange({ savingThrows })} />
    </div>
  );
}

export function ClassProficiencyFields({ form, onChange, dictionary, gear }: FieldsProps<ClassForm> & { gear: GearChoices }) {
  const t = dictionary.contentWizard.class;
  return (
    <div className="space-y-5">
      <NumberField label={t.skillCount} value={form.skillCount} min={0} max={18} onChange={(value) => value !== null && onChange({ skillCount: value })} />
      <CheckboxGroup legend={t.skillFrom} values={form.skillFrom} options={skillOptions(dictionary)} onChange={(skillFrom) => onChange({ skillFrom })} />
      <CheckboxGroup
        legend={t.weapons}
        values={form.weaponCategories}
        options={WEAPON_CATEGORIES.map((value) => ({ value, label: dictionary.rules.weaponCategories[value] }))}
        onChange={(weaponCategories) => onChange({ weaponCategories })}
        columns={2}
      />
      <CheckboxGroup
        legend={t.armor}
        values={form.armor}
        options={ARMOR_TRAINING.map((value) => ({ value, label: dictionary.rules.armorTraining[value] }))}
        onChange={(armor) => onChange({ armor })}
        columns={2}
      />
      <ToolProficiencyFields tools={form.tools} onChange={(tools) => onChange({ tools })} choices={gear} dictionary={dictionary} />
    </div>
  );
}

/** Levels of the spell table before "All 20 levels" */
const FIRST_LEVELS = 5;

export function ClassSpellcastingFields({ form, onChange, dictionary }: FieldsProps<ClassForm>) {
  const t = dictionary.contentWizard.class;
  const [all, setAll] = useState(false);
  const tables: SlotTable[] = form.casting === 'pact' ? ['pact'] : ['full', 'half'];
  if (form.slotTable === 'custom') tables.push('custom');
  const setColumn = (column: 'cantrips' | 'preparedSpells', index: number, value: number | null) =>
    onChange({ [column]: form[column].map((entry, at) => (at === index ? value : entry)) } as Partial<ClassForm>);
  return (
    <div className="space-y-5">
      <ChoiceRows
        label={t.casting}
        hideLabel
        value={form.casting}
        onChange={(casting) => onChange({ casting, slotTable: casting === 'none' ? 'none' : casting === 'pact' ? 'pact' : form.slotTable === 'pact' || form.slotTable === 'none' ? 'full' : form.slotTable })}
        options={(['none', 'prepared', 'pact'] as const).map((value) => ({ value, label: t.castingKinds[value] }))}
      />
      {form.casting !== 'none' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label={t.castingAbility} value={form.castingAbility} options={abilityOptions(dictionary)} onChange={(castingAbility) => onChange({ castingAbility })} />
            <SelectField<SlotTable> label={t.slotTable} value={form.slotTable} options={tables.map((value) => ({ value, label: t.slotTables[value] }))} onChange={(slotTable) => onChange({ slotTable })} />
          </div>
          <FieldPart title={t.byLevel} hint={t.spellTable}>
          <div className="realm-surface">
            <table className="w-full table-fixed text-sm">
              <thead className="text-2xs text-fg-muted">
                <tr>
                  <th scope="col" className="w-16 px-3 py-2 text-left font-normal">
                    {t.level}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-normal">
                    {t.cantrips}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-normal">
                    {t.prepared}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {form.cantrips.slice(0, all ? undefined : FIRST_LEVELS).map((cantrips, index) => (
                  <tr key={index}>
                    <th scope="row" className="px-3 py-1 text-left font-medium text-fg">
                      {index + 1}
                    </th>
                    <td className="px-3 py-1">
                      <NumberField hideLabel label={formatMessage(t.cantripsAt, { level: index + 1 })} value={cantrips} min={0} max={10} optional onChange={(value) => setColumn('cantrips', index, value)} />
                    </td>
                    <td className="px-3 py-1">
                      <NumberField
                        hideLabel
                        label={formatMessage(t.preparedAt, { level: index + 1 })}
                        value={form.preparedSpells[index]}
                        min={0}
                        max={30}
                        optional
                        onChange={(value) => setColumn('preparedSpells', index, value)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!all && (
            <Button type="button" variant="ghost" onClick={() => setAll(true)}>
              {formatMessage(t.allLevels, { count: form.cantrips.length })}
            </Button>
          )}
          </FieldPart>
        </>
      )}
    </div>
  );
}

export function ClassProgressionFields({ form, onChange, dictionary }: FieldsProps<ClassForm>) {
  const t = dictionary.contentWizard.class;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label={t.subclassLevel}
          value={form.subclassLevel}
          min={1}
          max={20}
          onChange={(value) => value !== null && onChange({ subclassLevel: value, subclassFeatureLevels: [value, ...form.subclassFeatureLevels.filter((level) => level > value)] })}
        />
        <LevelsField
          label={t.subclassFeatureLevels}
          hint={t.subclassFeatureLevelsHint}
          levels={form.subclassFeatureLevels}
          error={dictionary.contentWizard.features.levelsInvalid}
          onChange={(subclassFeatureLevels) => onChange({ subclassFeatureLevels })}
        />
      </div>
      {form.kept.counters.length > 0 && <Alert tone="info">{t.keptCounters}</Alert>}
    </div>
  );
}

export function classProblem(form: ClassForm, step: 'core' | 'proficiencies' | 'spellcasting' | 'progression', dictionary: TranslationDictionary): string | null {
  const t = dictionary.contentWizard.class;
  if (step === 'core') return form.primaryAbilities.length === 0 ? t.primaryRequired : form.savingThrows.length === 0 ? t.savingThrowsRequired : null;
  if (step === 'proficiencies') {
    if (form.skillFrom.length === 0 || form.skillFrom.length < form.skillCount) return t.skillsInvalid;
    const problem = gearProblem(form.tools, form.equipment);
    return problem === 'emptyChoice' ? gearProblemText(problem, dictionary) : null;
  }
  if (step === 'spellcasting') return form.casting !== 'none' && form.slotTable === 'none' ? t.slotTableRequired : null;
  return form.subclassFeatureLevels[0] !== form.subclassLevel ? t.subclassLevelsInvalid : null;
}

// ---------------------------------------------------------------------------
// Subclasses
// ---------------------------------------------------------------------------

export interface ClassChoice {
  /** SRD slug or campaign reference, as stored in the subclass */
  value: string;
  label: string;
}

export function SubclassClassField({
  form,
  onChange,
  dictionary,
  classes,
  classLevels,
}: FieldsProps<SubclassForm> & { classes: readonly ClassChoice[]; classLevels: readonly number[] | null }) {
  const t = dictionary.contentWizard.subclass;
  return (
    <div className="space-y-2">
      <SelectField
        label={t.class}
        value={form.classRef}
        options={[{ value: '', label: t.chooseClass }, ...classes]}
        onChange={(classRef) => onChange({ classRef })}
      />
      {form.classRef && (
        <p className="text-2xs text-fg-muted">{classLevels ? formatMessage(t.classLevels, { levels: classLevels.join(', ') }) : t.loadingClass}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Species
// ---------------------------------------------------------------------------

export function SpeciesFields({ form, onChange, dictionary }: FieldsProps<SpeciesForm>) {
  const t = dictionary.contentWizard.species;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={dictionary.contentWizard.creature.creatureType}
          value={form.creatureType}
          options={CREATURE_TYPES.map((type) => ({ value: type, label: dictionary.vocabulary.creatureTypes[type] }))}
          onChange={(creatureType) => onChange({ creatureType })}
        />
        <TextField label={t.height} hint={t.heightHint} value={form.height} onChange={(height) => onChange({ height })} required maxLength={200} />
        <NumberField label={t.speed} value={form.speed} min={0} max={120} onChange={(value) => value !== null && onChange({ speed: value })} />
        <NumberField label={t.darkvision} value={form.darkvision} min={0} max={300} optional onChange={(darkvision) => onChange({ darkvision })} />
      </div>
      <CheckboxGroup legend={t.sizes} values={form.sizes} options={SIZES.map((value) => ({ value, label: dictionary.rules.sizes[value] }))} onChange={(sizes) => onChange({ sizes })} />
      <RowSurface>
      <BoxRow checked={form.ownAbilityIncreases} onChange={(ownAbilityIncreases) => onChange({ ownAbilityIncreases })} label={t.ownIncreases} description={t.ownIncreasesHint} />
      </RowSurface>
    </div>
  );
}

export function speciesProblem(form: SpeciesForm, dictionary: TranslationDictionary): string | null {
  const t = dictionary.contentWizard.species;
  if (form.sizes.length === 0) return t.sizesRequired;
  if (!form.height.trim()) return formatMessage(dictionary.contentWizard.required, { field: t.height });
  return null;
}

// ---------------------------------------------------------------------------
// Backgrounds
// ---------------------------------------------------------------------------

export interface FeatChoice {
  value: string;
  label: string;
  variants: readonly { key: string; label: string }[] | null;
}

export function BackgroundFields({ form, onChange, dictionary, feats, choiceFeats, choice = true, affected }: FieldsProps<BackgroundForm> & {
  feats: readonly FeatChoice[];
  /** Every feat a choice may list (any category) */
  choiceFeats?: readonly FeatChoice[];
  /** SRD backgrounds keep a fixed feat */
  choice?: boolean;
  /** Characters whose increase the changed abilities no longer fit */
  affected?: ReactNode;
}) {
  const t = dictionary.contentWizard.background;
  const feat = feats.find((entry) => entry.value === form.feat);
  // Listed feats the lists no longer offer (removed from the campaign) stay visible so they can be taken off
  const offered = choiceFeats ?? feats;
  const listable = [
    ...[...offered].sort((a, b) => compareLabels(a.label, b.label)),
    ...form.choiceFeats.filter((ref) => !offered.some((entry) => entry.value === ref)).map((ref) => ({ value: ref, label: t.unavailableFeat })),
  ];
  return (
    <div className="space-y-5">
      <CheckboxGroup<Ability>
        legend={t.abilityScores}
        hint={t.abilityScoresHint}
        values={form.abilityScores}
        options={abilityOptions(dictionary)}
        onChange={(abilityScores) => onChange({ abilityScores })}
      />
      {affected}
      {choice && (
        <ChoiceRows<BackgroundForm['featMode']>
          label={t.featMode}
          value={form.featMode}
          options={[
            { value: 'fixed', label: t.featModes.fixed },
            { value: 'choice', label: t.featModes.choice },
          ]}
          onChange={(featMode) => onChange({ featMode })}
        />
      )}
      {form.featMode === 'fixed' || !choice ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t.feat}
            value={form.feat}
            options={feats.some((entry) => entry.value === form.feat) ? feats : [{ value: form.feat, label: form.feat }, ...feats]}
            onChange={(value) => onChange({ feat: value, featVariant: null })}
          />
          {feat?.variants && feat.variants.length > 0 && (
            <SelectField
              label={t.featVariant}
              value={form.featVariant ?? ''}
              options={[{ value: '', label: '' }, ...feat.variants.map((variant) => ({ value: variant.key, label: variant.label }))]}
              onChange={(value) => onChange({ featVariant: value || null })}
            />
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <CheckboxGroup legend={t.choiceFeats} hint={t.choiceFeatsHint} values={form.choiceFeats} options={listable} onChange={(choiceFeats) => onChange({ choiceFeats })} />
          <SelectField
            label={t.choiceCategory}
            value={form.choiceCategory ?? ''}
            options={[{ value: '', label: t.noCategory }, ...FEAT_CATEGORIES.map((category) => ({ value: category, label: dictionary.contentWizard.feat.categories[category] }))]}
            onChange={(value) => onChange({ choiceCategory: FEAT_CATEGORIES.find((category) => category === value) ?? null })}
          />
        </div>
      )}
      <CheckboxGroup legend={t.skills} values={form.skills} options={skillOptions(dictionary)} onChange={(skills) => onChange({ skills })} />
    </div>
  );
}

export function backgroundProblem(form: BackgroundForm, dictionary: TranslationDictionary, feats: readonly FeatChoice[]): string | null {
  const t = dictionary.contentWizard.background;
  if (form.abilityScores.length !== 3) return t.abilityScoresInvalid;
  if (form.skills.length === 0) return t.skillsRequired;
  if (form.featMode === 'choice') return form.choiceFeats.length === 0 && !form.choiceCategory ? t.choiceEmpty : null;
  const feat = feats.find((entry) => entry.value === form.feat);
  if (feat?.variants && feat.variants.length > 0 && !feat.variants.some((variant) => variant.key === form.featVariant)) return t.featVariantRequired;
  return null;
}

// ---------------------------------------------------------------------------
// Feats
// ---------------------------------------------------------------------------

export function FeatFields({ form, onChange, dictionary }: FieldsProps<FeatForm>) {
  const t = dictionary.contentWizard.feat;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={t.category} value={form.category} options={FEAT_CATEGORIES.map((value) => ({ value, label: t.categories[value] }))} onChange={(category) => onChange({ category })} />
        <NumberField label={t.prerequisiteLevel} value={form.prerequisiteLevel} min={1} max={20} optional onChange={(prerequisiteLevel) => onChange({ prerequisiteLevel })} />
      </div>
      <RowSurface>
        <BoxRow checked={form.repeatable} onChange={(repeatable) => onChange({ repeatable })} label={t.repeatable} />
      </RowSurface>
      <CheckboxGroup<Ability>
        legend={t.prerequisiteAbilities}
        values={form.prerequisiteAbilities}
        options={abilityOptions(dictionary)}
        onChange={(prerequisiteAbilities) => onChange({ prerequisiteAbilities })}
      />
      {form.prerequisiteAbilities.length > 0 && (
        <NumberField label={t.prerequisiteScore} value={form.prerequisiteScore} min={1} max={30} optional onChange={(prerequisiteScore) => onChange({ prerequisiteScore })} />
      )}
      {(form.kept.grants || form.kept.variants) && <Alert tone="info">{t.keptMechanics}</Alert>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Languages (plan M7)
// ---------------------------------------------------------------------------

export function LanguageFields({ form, onChange, dictionary }: FieldsProps<LanguageForm>) {
  const t = dictionary.contentWizard.language;
  const setDialect = (index: number, name: string) => onChange({ dialects: form.dialects.map((dialect, at) => (at === index ? name : dialect)) });
  return (
    <div className="space-y-5">
      <ChoiceRows
        label={t.rarity}
        value={form.rarity}
        options={(['standard', 'rare'] as const).map((value) => ({ value, label: t.rarities[value] }))}
        onChange={(rarity) => onChange({ rarity })}
        hint={t.rarityHint}
      />
      <TextField label={t.script} hint={t.scriptHint} value={form.script} maxLength={500} onChange={(script) => onChange({ script })} />
      <fieldset className="space-y-3">
        <legend className="realm-field-label mb-1.5">{t.dialects}</legend>
        <p className="text-2xs text-fg-muted">{t.dialectsHint}</p>
        {form.dialects.map((dialect, index) => (
          <div key={index} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <TextField label={formatMessage(t.dialect, { number: index + 1 })} value={dialect} maxLength={120} onChange={(name) => setDialect(index, name)} />
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              icon="trash"
              aria-label={formatMessage(t.removeDialect, { number: index + 1 })}
              onClick={() => onChange({ dialects: form.dialects.filter((_, at) => at !== index) })}
            />
          </div>
        ))}
        {form.dialects.length < MAX_DIALECTS && (
          <Button type="button" variant="ghost" icon="plus" onClick={() => onChange({ dialects: [...form.dialects, ''] })}>
            {t.addDialect}
          </Button>
        )}
      </fieldset>
    </div>
  );
}
