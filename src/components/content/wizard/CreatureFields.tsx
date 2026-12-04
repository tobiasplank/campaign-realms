/**
 * Form parts of a stat block (CreatureForm, src/lib/campaignContent/drafts.ts),
 * shared by the creature wizard and the stat block of NPCs: type, vitals,
 * abilities and details, traits and actions, plus the SRD template picker.
 */
import { useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import Icon from '../../base/Icon';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import { formatChallengeRating } from '../StatBlock';
import { searchable } from '../workspace';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { localize, type LocalizedText } from '../../../lib/srd/content';
import {
  ABILITIES,
  ALIGNMENTS,
  CREATURE_TYPES,
  MONSTER_DETAILS,
  MONSTER_SECTIONS,
  SIZES,
  SPEED_MODES,
  type Alignment,
  type MonsterData,
  type MonsterSection,
  type Size,
} from '../../../lib/srd/schema';
import {
  abilityModifier,
  averageOfDice,
  CHALLENGE_RATINGS,
  challengeDefaults,
  formSpeed,
  speedLine,
  type CreatureForm,
} from '../../../lib/campaignContent/drafts';
import type { SrdIndexEntry } from '../../../lib/campaignContent/resolve';

export interface CreatureFieldsProps {
  form: CreatureForm;
  onChange: (patch: Partial<CreatureForm>) => void;
  lang: string;
  dictionary: TranslationDictionary;
}

const signed = (value: number) => (value >= 0 ? `+${value}` : `−${Math.abs(value)}`);

export function alignmentLabel(dictionary: TranslationDictionary, alignment: Alignment): string {
  return alignment === 'unaligned' ? dictionary.contentWizard.vocabulary.unaligned : dictionary.rules.alignments[alignment];
}

/** Size, creature type, alignment and the printed type line */
export function CreatureTypeFields({ form, onChange, dictionary }: CreatureFieldsProps) {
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
          options={CREATURE_TYPES.map((type) => ({ value: type, label: dictionary.contentWizard.vocabulary.creatureTypes[type] }))}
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
      <TextField label={t.typeLine} value={form.typeLine} onChange={(typeLine) => onChange({ typeLine })} hint={t.typeLineHint} required maxLength={200} />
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
export function CreatureAbilityFields({ form, onChange, dictionary }: CreatureFieldsProps) {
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
            <fieldset key={ability} className="space-y-2 rounded-xl border border-line-subtle bg-surface p-3">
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
        {MONSTER_DETAILS.map((detail) => (
          <TextField
            key={detail}
            label={t.details[detail]}
            value={form.details[detail]}
            onChange={(value) => onChange({ details: { ...form.details, [detail]: value } })}
            hint={(t.detailHints as Partial<Record<string, string>>)[detail]}
            maxLength={400}
          />
        ))}
        <NumberField label={t.passivePerception} value={form.passivePerception} min={0} max={50} onChange={(value) => value !== null && onChange({ passivePerception: value })} />
      </div>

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
                <li key={index} className="space-y-3 rounded-xl border border-line-subtle bg-surface p-3">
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

// ---------------------------------------------------------------------------
// SRD templates
// ---------------------------------------------------------------------------

export interface MonsterTemplate {
  slug: string;
  name: LocalizedText;
  description: LocalizedText;
  data: MonsterData;
}

export async function fetchMonster(slug: string): Promise<MonsterTemplate> {
  const response = await fetch(`/api/srd/monster/${slug}`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`SRD monster: ${response.status}`);
  const body = (await response.json()) as { entry: Omit<MonsterTemplate, 'slug'> };
  return { slug, ...body.entry };
}

const RESULT_LIMIT = 24;

interface TemplatePickerProps {
  monsters: readonly SrdIndexEntry[];
  selected: string | null;
  locale: string;
  dictionary: TranslationDictionary;
  onApply: (template: MonsterTemplate) => void;
}

/** Search over the SRD monsters; picking one loads its stat block */
export function TemplatePicker({ monsters, selected, locale, dictionary, onApply }: TemplatePickerProps) {
  const t = dictionary.contentWizard.template;
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);

  const results = useMemo(() => {
    const needle = searchable(query.trim());
    return monsters
      .filter((entry) => !needle || Object.values(entry.name).some((value) => searchable(value).includes(needle)))
      .sort((a, b) => collator.compare(localize(a.name, locale), localize(b.name, locale)))
      .slice(0, RESULT_LIMIT);
  }, [monsters, query, collator, locale]);

  const pick = async (slug: string) => {
    setLoading(slug);
    setFailed(false);
    try {
      onApply(await fetchMonster(slug));
    } catch (err) {
      console.error('[content] Loading the template failed:', err);
      setFailed(true);
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="space-y-3">
      <TextField label={t.search} value={query} onChange={setQuery} />
      {failed && <Alert tone="danger">{dictionary.contentManager.detailsFailed}</Alert>}
      {results.length === 0 ? (
        <p className="text-xs text-fg-muted">{t.noResults}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2" aria-label={t.results}>
          {results.map((entry) => {
            const active = entry.slug === selected;
            return (
              <li key={entry.slug}>
                <button
                  type="button"
                  className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm ${
                    active ? 'border-line-accent bg-brand/10 text-fg' : 'border-line-subtle bg-surface text-fg-secondary hover:bg-surface-hover'
                  }`}
                  aria-pressed={active}
                  disabled={loading !== null}
                  onClick={() => void pick(entry.slug)}
                >
                  <span className="min-w-0 truncate">{localize(entry.name, locale)}</span>
                  <span className="flex shrink-0 items-center gap-2 text-2xs text-fg-muted">
                    {loading === entry.slug ? <Icon name="loader" className="animate-spin text-accent" /> : active && <Icon name="check" className="text-accent" />}
                    {formatMessage(dictionary.contentManager.challengeRating, { cr: formatChallengeRating(entry.facts.challengeRating ?? 0) })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
