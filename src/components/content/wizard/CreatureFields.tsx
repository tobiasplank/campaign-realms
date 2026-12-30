/**
 * Form parts of a stat block (CreatureForm, src/lib/campaignContent/drafts.ts),
 * shared by the creature wizard and the stat block of commoners: type, vitals,
 * abilities and details, traits and actions.
 */
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import ComboboxField, { type ComboboxOption } from '../../base/ComboboxField';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import { formatChallengeRating } from '../statBlockLines';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/vocabulary';
import { formatMessage } from '../../../lib/ui/format';
import {
  ABILITIES,
  ALIGNMENTS,
  CONDITIONS,
  CREATURE_TYPES,
  DAMAGE_TYPES,
  MONSTER_SECTIONS,
  SIZES,
  SPEED_MODES,
  type Alignment,
  type Condition,
  type DamageType,
  type MonsterSection,
  type Size,
} from '../../../lib/srd/schema';
import {
  abilityModifier,
  averageOfDice,
  CHALLENGE_RATINGS,
  challengeDefaults,
  formSpeed,
  generatedDetail,
  generatedTypeLine,
  speedLine,
  syncCreature,
  type CreatureForm,
  type GeneratedDetail,
} from '../../../lib/campaignContent/drafts';
import type { StatBlockChoices } from './statBlockRefs';
import { compareLabels } from '../../../lib/ui/collate';

export interface CreatureFieldsProps {
  form: CreatureForm;
  onChange: (patch: Partial<CreatureForm>) => void;
  lang: string;
  dictionary: TranslationDictionary;
  /** Languages and items the stat block can name */
  refs: StatBlockChoices;
  /** Creates an item in the content wizard and returns here (phase F7) */
  onCreateItem?: (name: string) => void;
}

/** Applies a change and regenerates every printed line the DM has not edited */
const useSync = ({ form, onChange, lang, refs }: CreatureFieldsProps) => (patch: Partial<CreatureForm>) => onChange(syncCreature({ ...form, ...patch }, lang, refs.names));

const signed = (value: number) => (value >= 0 ? `+${value}` : `−${Math.abs(value)}`);

export function alignmentLabel(dictionary: TranslationDictionary, alignment: Alignment): string {
  if (alignment === 'unaligned') return dictionary.vocabulary.unaligned;
  if (alignment === 'any') return dictionary.vocabulary.anyAlignment;
  if (alignment === 'any-non-good') return dictionary.vocabulary.anyNonGoodAlignment;
  return dictionary.rules.alignments[alignment];
}

/** Size, creature type, alignment and the printed type line */
export function CreatureTypeFields(props: CreatureFieldsProps) {
  const { form, lang, dictionary } = props;
  const onChange = useSync(props);
  const t = dictionary.contentWizard.creature;
  const rules = dictionary.rules;
  const sizeOptions = SIZES.map((size) => ({ value: size, label: rules.sizes[size] }));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField<Size> label={t.sizes} value={form.sizes[0]} options={sizeOptions} onChange={(size) => onChange({ sizes: [size, ...form.sizes.slice(1).filter((other) => other !== size)] })} />
        <SelectField<Size | 'none'>
          label={t.secondSize}
          value={form.sizes[1] ?? 'none'}
          options={[{ value: 'none', label: t.noSecondSize }, ...sizeOptions.filter((option) => option.value !== form.sizes[0])]}
          onChange={(size) => onChange({ sizes: size === 'none' ? [form.sizes[0]] : [form.sizes[0], size] })}
        />
        <SelectField
          label={t.creatureType}
          value={form.creatureType}
          options={CREATURE_TYPES.map((type) => ({ value: type, label: dictionary.vocabulary.creatureTypes[type] }))}
          onChange={(creatureType) => onChange({ creatureType })}
        />
        <SelectField<Size | 'none'>
          label={t.swarmOf}
          value={form.swarmOf ?? 'none'}
          options={[{ value: 'none', label: t.noSwarm }, ...sizeOptions]}
          onChange={(size) => onChange({ swarmOf: size === 'none' ? null : size })}
        />
        <SelectField<Alignment>
          label={t.alignment}
          value={form.alignment}
          options={ALIGNMENTS.map((alignment) => ({ value: alignment, label: alignmentLabel(dictionary, alignment) }))}
          onChange={(alignment) => onChange({ alignment })}
        />
      </div>
      <TextField label={t.typeTags} value={form.typeTags} onChange={(typeTags) => onChange({ typeTags })} hint={t.typeTagsHint} maxLength={80} />
      <div className="space-y-2">
        <TextField
          label={t.typeLine}
          value={form.typeLine}
          onChange={(typeLine) => props.onChange({ typeLine, typeLineEdited: true })}
          hint={t.typeLineHint}
          required
          maxLength={200}
        />
        {form.typeLineEdited && (
          <Button type="button" size="sm" variant="ghost" icon="rotate-ccw" onClick={() => props.onChange({ typeLineEdited: false, typeLine: generatedTypeLine(form, lang) })}>
            {t.resetTypeLine}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Armor class, initiative, hit points and speed */
export function CreatureVitalsFields({ form, onChange, lang, dictionary }: CreatureFieldsProps) {
  const t = dictionary.contentWizard.creature;
  const average = averageOfDice(form.hitPointsFormula);
  const printedSpeed = form.speedTextEdited ? form.speedText : speedLine(formSpeed(form), lang);
  const setSpeed = (patch: Partial<CreatureForm['speed']>) => onChange({ speed: { ...form.speed, ...patch } });
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField label={t.armorClass} value={form.armorClass} min={1} max={40} onChange={(value) => value !== null && onChange({ armorClass: value })} />
        <NumberField label={t.initiative} value={form.initiative} min={-10} max={30} onChange={(value) => value !== null && onChange({ initiative: value })} />
        <TextField label={t.hitPointsFormula} value={form.hitPointsFormula} onChange={(hitPointsFormula) => onChange({ hitPointsFormula })} hint={t.hitPointsFormulaHint} maxLength={40} />
        <div className="space-y-2">
          <NumberField label={t.hitPointsAverage} value={form.hitPointsAverage} min={1} max={9999} onChange={(value) => value !== null && onChange({ hitPointsAverage: value })} />
          {average !== null && average >= 1 && average !== form.hitPointsAverage && (
            <Button type="button" size="sm" variant="ghost" icon="dices" onClick={() => onChange({ hitPointsAverage: average })}>
              {formatMessage(t.useAverage, { average })}
            </Button>
          )}
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-heading">{t.speed}</legend>
        <div className="grid gap-4 grid-cols-2 sm:grid-cols-5">
          <NumberField label={t.walk} value={form.speed.walk} min={0} max={1000} onChange={(value) => value !== null && setSpeed({ walk: value })} />
          {SPEED_MODES.map((mode) => (
            <NumberField key={mode} label={t.modes[mode]} value={form.speed[mode]} min={0} max={1000} optional onChange={(value) => setSpeed({ [mode]: value })} />
          ))}
        </div>
        {form.speed.fly !== null && <Checkbox checked={form.speed.hover} onChange={(hover) => setSpeed({ hover })} label={t.hover} />}
        <TextField
          label={t.speedText}
          value={printedSpeed}
          onChange={(speedText) => onChange({ speedText, speedTextEdited: true })}
          hint={t.speedTextHint}
          maxLength={200}
        />
        {form.speedTextEdited && (
          <Button type="button" size="sm" variant="ghost" icon="rotate-ccw" onClick={() => onChange({ speedTextEdited: false, speedText: speedLine(formSpeed(form), lang) })}>
            {t.resetSpeedText}
          </Button>
        )}
      </fieldset>
    </div>
  );
}

/** Ability scores with saves, detail lines and challenge */
export function CreatureAbilityFields(props: CreatureFieldsProps) {
  const { form, onChange, dictionary } = props;
  const t = dictionary.contentWizard.creature;
  const rules = dictionary.rules;
  const setAbility = (ability: (typeof ABILITIES)[number], patch: Partial<CreatureForm['abilities'][typeof ability]>) =>
    onChange({ abilities: { ...form.abilities, [ability]: { ...form.abilities[ability], ...patch } } });
  return (
    <div className="space-y-6">
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
        {ABILITIES.map((ability) => {
          const score = form.abilities[ability].score;
          return (
            <fieldset key={ability} className="space-y-2 rounded-xl border border-line-subtle realm-surface p-3">
              <legend className="px-1 text-xs font-semibold text-heading">
                {rules.abilities[ability]} <span className="text-fg-muted">({signed(abilityModifier(score))})</span>
              </legend>
              <NumberField label={t.score} value={score} min={1} max={30} onChange={(value) => value !== null && setAbility(ability, { score: value })} />
              <NumberField label={t.save} value={form.abilities[ability].save} min={-10} max={30} onChange={(value) => value !== null && setAbility(ability, { save: value })} />
            </fieldset>
          );
        })}
      </div>
      <p className="text-2xs text-fg-muted">{t.saveHint}</p>

      <div className="grid gap-4 sm:grid-cols-2">
        {(['skills', 'senses'] as const).map((detail) => (
          <TextField
            key={detail}
            label={t.details[detail]}
            value={form.details[detail]}
            onChange={(value) => onChange({ details: { ...form.details, [detail]: value } })}
            hint={t.detailHints[detail]}
            maxLength={400}
          />
        ))}
        <NumberField label={t.passivePerception} value={form.passivePerception} min={0} max={50} onChange={(value) => value !== null && onChange({ passivePerception: value })} />
      </div>

      <CreatureDetailLines {...props} />

      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t.challengeRating}
          value={String(form.challengeRating)}
          options={CHALLENGE_RATINGS.map((cr) => ({ value: String(cr), label: formatChallengeRating(cr) }))}
          onChange={(value) => {
            const challengeRating = Number(value);
            onChange({ challengeRating, ...challengeDefaults(challengeRating) });
          }}
        />
        <NumberField label={t.proficiencyBonus} value={form.proficiencyBonus} min={0} max={20} onChange={(value) => value !== null && onChange({ proficiencyBonus: value })} />
        <NumberField label={t.xp} value={form.xp} min={0} max={1000000} onChange={(value) => value !== null && onChange({ xp: value })} />
        <NumberField label={t.xpLair} value={form.xpLair} min={0} max={1000000} optional onChange={(xpLair) => onChange({ xpLair })} />
      </div>
    </div>
  );
}

/**
 * Defenses, languages and gear (phase F7): chosen from the keys of the
 * rules engine and the languages and items of the SRD and the campaign;
 * each printed line follows the choice until the DM edits it.
 */
function CreatureDetailLines(props: CreatureFieldsProps) {
  const { form, lang, dictionary, refs, onCreateItem } = props;
  const sync = useSync(props);
  const t = dictionary.contentWizard.creature;
  const vocabulary = dictionary.vocabulary;
  const damageOptions: ComboboxOption[] = DAMAGE_TYPES.map((type) => ({ value: type, label: vocabulary.damageTypes[type] })).sort((a, b) => compareLabels(a.label, b.label, lang));
  const conditionOptions: ComboboxOption[] = CONDITIONS.map((condition) => ({ value: condition, label: vocabulary.conditions[condition] })).sort((a, b) => compareLabels(a.label, b.label, lang));

  const combobox = (field: string, options: readonly ComboboxOption[], value: readonly string[], onChange: (value: string[]) => void, extra?: Partial<React.ComponentProps<typeof ComboboxField>>) => (
    <ComboboxField
      label={field}
      options={options}
      value={value}
      onChange={onChange}
      labelOf={refs.names.name}
      searchLabel={formatMessage(t.choose, { field })}
      placeholder={t.searchPlaceholder}
      clearLabel={t.clearSearch}
      removeLabel={t.removeValue}
      noMatches={t.noMatches}
      max={40}
      {...extra}
    />
  );
  const setDefense = (key: keyof CreatureForm['defenses'], value: string[]) => sync({ defenses: { ...form.defenses, [key]: value } });

  const printed = (detail: GeneratedDetail) => (
    <div className="space-y-2">
      <TextField
        label={formatMessage(t.printed, { field: t.details[detail] })}
        value={form.details[detail]}
        onChange={(value) => props.onChange({ details: { ...form.details, [detail]: value }, detailsEdited: { ...form.detailsEdited, [detail]: true } })}
        hint={detail === 'languages' ? t.languagesPrintedHint : t.printedHint}
        maxLength={400}
      />
      {form.detailsEdited[detail] && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          icon="rotate-ccw"
          onClick={() =>
            props.onChange({
              details: { ...form.details, [detail]: generatedDetail(form, detail, lang, refs.names) },
              detailsEdited: { ...form.detailsEdited, [detail]: false },
            })
          }
        >
          {t.resetPrinted}
        </Button>
      )}
    </div>
  );
  const group = (title: string, children: React.ReactNode) => (
    <section className="space-y-4 rounded-xl border border-line-subtle realm-surface p-4" aria-label={title}>
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      {children}
    </section>
  );

  return (
    <div className="space-y-4">
      <p className="text-2xs text-fg-muted">{t.defensesHint}</p>
      {(['resistances', 'vulnerabilities'] as const).map((key) => (
        <div key={key}>
          {group(
            t.details[key],
            <>
              {combobox(t.damageTypes, damageOptions, form.defenses[key], (value) => setDefense(key, value as DamageType[]))}
              {printed(key)}
            </>,
          )}
        </div>
      ))}
      {group(
        t.details.immunities,
        <>
          {combobox(t.damageTypes, damageOptions, form.defenses.immunities, (value) => setDefense('immunities', value as DamageType[]))}
          {combobox(t.conditionImmunities, conditionOptions, form.defenses.conditionImmunities, (value) => setDefense('conditionImmunities', value as Condition[]))}
          {printed('immunities')}
        </>,
      )}
      {group(
        t.details.languages,
        <>
          {combobox(t.details.languages, refs.languages, form.languages, (languages) => sync({ languages }))}
          {printed('languages')}
        </>,
      )}
      {group(
        t.details.gear,
        <>
          {combobox(
            t.details.gear,
            refs.items,
            form.gear,
            (gear) => sync({ gear }),
            onCreateItem ? { create: { label: t.createItem, onCreate: onCreateItem }, hint: t.createHint } : undefined,
          )}
          {printed('gear')}
        </>,
      )}
    </div>
  );
}

/** Traits, actions, bonus actions, reactions and legendary actions */
export function CreatureSectionFields({ form, onChange, dictionary }: CreatureFieldsProps) {
  const t = dictionary.contentWizard.creature;
  const setSection = (key: MonsterSection, patch: Partial<CreatureForm['sections'][MonsterSection]>) =>
    onChange({ sections: { ...form.sections, [key]: { ...form.sections[key], ...patch } } });
  return (
    <div className="space-y-8">
      {MONSTER_SECTIONS.map((key) => {
        const section = form.sections[key];
        const setEntries = (entries: CreatureForm['sections'][MonsterSection]['entries']) => setSection(key, { entries });
        const move = (index: number, by: number) => {
          const entries = [...section.entries];
          const [entry] = entries.splice(index, 1);
          entries.splice(index + by, 0, entry);
          setEntries(entries);
        };
        return (
          <section key={key} className="space-y-3" aria-labelledby={`section-${key}`}>
            <h3 id={`section-${key}`} className="font-serif text-lg font-semibold text-heading">
              {dictionary.statBlock.sections[key]}
            </h3>
            {(key === 'legendaryActions' || section.intro) && (
              <TextField label={t.sectionIntro} value={section.intro} onChange={(intro) => setSection(key, { intro })} hint={t.sectionIntroHint} rows={2} maxLength={2000} />
            )}
            {section.entries.length === 0 && <p className="text-xs text-fg-muted">{t.noEntries}</p>}
            <ol className="space-y-3">
              {section.entries.map((entry, index) => (
                <li key={index} className="space-y-3 rounded-xl border border-line-subtle realm-surface p-3">
                  <TextField
                    label={t.entryName}
                    value={entry.name}
                    onChange={(name) => setEntries(section.entries.map((other, at) => (at === index ? { ...other, name } : other)))}
                    maxLength={200}
                  />
                  <TextField
                    label={t.entryText}
                    value={entry.text}
                    onChange={(text) => setEntries(section.entries.map((other, at) => (at === index ? { ...other, text } : other)))}
                    hint={index === 0 ? t.entryTextHint : undefined}
                    rows={4}
                    maxLength={8000}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="ghost" icon="arrow-up" disabled={index === 0} onClick={() => move(index, -1)}>
                      {t.moveUp}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" icon="arrow-down" disabled={index === section.entries.length - 1} onClick={() => move(index, 1)}>
                      {t.moveDown}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => setEntries(section.entries.filter((_, at) => at !== index))}>
                      {t.removeEntry}
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
            <Button type="button" size="sm" variant="secondary" icon="plus" onClick={() => setEntries([...section.entries, { name: '', text: '' }])}>
              {t.addEntry}
            </Button>
          </section>
        );
      })}
    </div>
  );
}

/** Problems of a stat block form, already translated; null when it can be saved */
export function creatureProblem(form: CreatureForm, part: 'type' | 'vitals' | 'sections', dictionary: TranslationDictionary): string | null {
  const t = dictionary.contentWizard.creature;
  if (part === 'type' && !form.typeLine.trim()) return t.typeLineRequired;
  if (part === 'vitals' && averageOfDice(form.hitPointsFormula) === null) return t.hitDiceInvalid;
  if (part === 'sections') {
    const incomplete = MONSTER_SECTIONS.some((key) => form.sections[key].entries.some((entry) => Boolean(entry.name.trim()) !== Boolean(entry.text.trim())));
    if (incomplete) return t.entryIncomplete;
  }
  return null;
}
