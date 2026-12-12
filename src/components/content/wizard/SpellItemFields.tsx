/**
 * Form parts of spells and items (SpellForm, ItemForm in
 * src/lib/campaignContent/drafts.ts).
 */
import Checkbox from '../../base/Checkbox';
import NumberField from '../../base/NumberField';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { refKey } from '../../../lib/rules/srd521/content';
import {
  ARMOR_TRAINING,
  DAMAGE_TYPES,
  ITEM_RARITIES,
  SPELL_COMPONENTS,
  SPELL_SCHOOLS,
  WEAPON_MASTERIES,
  WEAPON_PROPERTIES,
  type WeaponProperty,
} from '../../../lib/srd/schema';
import { AMMUNITION_SLUGS, averageOfDice, ITEM_FORM_KINDS, type ItemForm, type SpellForm } from '../../../lib/campaignContent/drafts';
import type { ClassChoice } from './OptionFields';
import { REPAIR_MATERIALS } from '../../../lib/rules/srd521/repair';

const SPELL_LEVELS = Array.from({ length: 10 }, (_, level) => level);

interface SpellFieldsProps {
  form: SpellForm;
  onChange: (patch: Partial<SpellForm>) => void;
  dictionary: TranslationDictionary;
}

export function SpellBasicsFields({ form, onChange, dictionary, classes }: SpellFieldsProps & { classes: readonly ClassChoice[] }) {
  const t = dictionary.contentWizard.spell;
  const rules = dictionary.rules;
  // Campaign classes are stored by reference; any revision names the same class
  const isListed = (value: string) => form.classes.some((other) => refKey(other) === refKey(value));
  const toggleClass = (value: string, on: boolean) =>
    onChange({ classes: on ? [...form.classes, value] : form.classes.filter((other) => refKey(other) !== refKey(value)) });
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t.level}
          value={String(form.level)}
          options={SPELL_LEVELS.map((level) => ({ value: String(level), label: level === 0 ? t.cantrip : formatMessage(rules.spellLevel, { level }) }))}
          onChange={(value) => onChange({ level: Number(value) })}
        />
        <SelectField
          label={t.school}
          value={form.school}
          options={SPELL_SCHOOLS.map((school) => ({ value: school, label: rules.spellSchools[school] }))}
          onChange={(school) => onChange({ school })}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t.classes}</legend>
        <p className="text-2xs text-fg-faint">{t.classesHint}</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {classes.map((entry) => (
            <Checkbox key={entry.value} checked={isListed(entry.value)} onChange={(on) => toggleClass(entry.value, on)} label={entry.label} />
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export function SpellMechanicsFields({ form, onChange, dictionary }: SpellFieldsProps) {
  const t = dictionary.contentWizard.spell;
  const toggleComponent = (component: (typeof SPELL_COMPONENTS)[number], on: boolean) =>
    onChange({ components: on ? [...form.components, component] : form.components.filter((other) => other !== component) });
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t.castingTime} value={form.castingTime} onChange={(castingTime) => onChange({ castingTime })} hint={t.castingTimeHint} required maxLength={200} />
        <TextField label={t.range} value={form.range} onChange={(range) => onChange({ range })} hint={t.rangeHint} required maxLength={200} />
        <TextField label={t.duration} value={form.duration} onChange={(duration) => onChange({ duration })} hint={t.durationHint} required maxLength={200} />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox checked={form.ritual} onChange={(ritual) => onChange({ ritual })} label={t.ritual} />
        <Checkbox checked={form.concentration} onChange={(concentration) => onChange({ concentration })} label={t.concentration} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t.components}</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {SPELL_COMPONENTS.map((component) => (
            <Checkbox key={component} checked={form.components.includes(component)} onChange={(on) => toggleComponent(component, on)} label={t.componentNames[component]} />
          ))}
        </div>
      </fieldset>
      {form.components.includes('M') && (
        <TextField label={t.material} value={form.material} onChange={(material) => onChange({ material })} hint={t.materialHint} required maxLength={400} />
      )}
    </div>
  );
}

export function spellProblem(form: SpellForm, step: 'basics' | 'mechanics', dictionary: TranslationDictionary): string | null {
  const t = dictionary.contentWizard.spell;
  const required = (field: string) => formatMessage(dictionary.contentWizard.required, { field });
  if (step === 'basics') return form.classes.length === 0 ? t.classesRequired : null;
  if (!form.castingTime.trim()) return required(t.castingTime);
  if (!form.range.trim()) return required(t.range);
  if (!form.duration.trim()) return required(t.duration);
  if (form.components.length === 0) return t.componentsRequired;
  if (form.components.includes('M') && !form.material.trim()) return required(t.material);
  return null;
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

interface ItemFieldsProps {
  form: ItemForm;
  onChange: (patch: Partial<ItemForm>) => void;
  dictionary: TranslationDictionary;
}

export function ItemBasicsFields({ form, onChange, dictionary }: ItemFieldsProps) {
  const t = dictionary.contentWizard.item;
  const vocabulary = dictionary.contentWizard.vocabulary;
  return (
    <div className="space-y-5">
      <SegmentedControl
        label={t.itemKind}
        value={form.itemKind}
        onChange={(itemKind) => onChange({ itemKind })}
        options={ITEM_FORM_KINDS.map((kind) => ({ value: kind, label: t.itemKinds[kind] }))}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField label={t.cost} value={form.costGp} min={0} max={10000000} step={0.01} optional onChange={(costGp) => onChange({ costGp })} />
        <NumberField label={t.weight} value={form.weight} min={0} max={100000} step={0.01} optional onChange={(weight) => onChange({ weight })} />
      </div>
      <Toggle checked={form.magic} onChange={(magic) => onChange({ magic })} label={t.magic} />
      {form.magic && (
        <div className="space-y-4 rounded-xl border border-line-subtle bg-surface p-4">
          <SelectField label={t.rarity} value={form.rarity} options={ITEM_RARITIES.map((rarity) => ({ value: rarity, label: vocabulary.rarities[rarity] }))} onChange={(rarity) => onChange({ rarity })} />
          <Checkbox checked={form.attunement} onChange={(attunement) => onChange({ attunement })} label={t.attunement} />
          {form.attunement && (
            <TextField label={t.attunementNote} value={form.attunementNote} onChange={(attunementNote) => onChange({ attunementNote })} hint={t.attunementNoteHint} maxLength={200} />
          )}
        </div>
      )}
    </div>
  );
}

export function ItemPropertiesFields({ form, onChange, dictionary }: ItemFieldsProps) {
  const t = dictionary.contentWizard.item;
  const vocabulary = dictionary.contentWizard.vocabulary;
  const rules = dictionary.rules;
  const weapon = form.weapon;
  const armor = form.armor;
  const setWeapon = (patch: Partial<ItemForm['weapon']>) => onChange({ weapon: { ...weapon, ...patch } });
  const setArmor = (patch: Partial<ItemForm['armor']>) => onChange({ armor: { ...armor, ...patch } });
  const toggleProperty = (property: WeaponProperty, on: boolean) =>
    setWeapon({ properties: on ? WEAPON_PROPERTIES.filter((other) => other === property || weapon.properties.includes(other)) : weapon.properties.filter((other) => other !== property) });

  if (form.itemKind === 'armor') {
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={t.armorTraining} value={armor.training} options={ARMOR_TRAINING.map((training) => ({ value: training, label: rules.armorTraining[training] }))} onChange={(training) => setArmor({ training })} />
        <NumberField label={t.baseArmorClass} value={armor.baseArmorClass} min={0} max={30} onChange={(value) => value !== null && setArmor({ baseArmorClass: value })} />
        <SelectField
          label={t.dexterity}
          value={armor.dexterity}
          options={(['full', 'max2', 'none'] as const).map((value) => ({ value, label: t.dexterityOptions[value] }))}
          onChange={(dexterity) => setArmor({ dexterity })}
        />
        <NumberField label={t.strength} value={armor.strength} min={1} max={30} optional onChange={(strength) => setArmor({ strength })} />
        <Checkbox className="sm:col-span-2" checked={armor.stealthDisadvantage} onChange={(stealthDisadvantage) => setArmor({ stealthDisadvantage })} label={t.stealthDisadvantage} />
        <DurabilityFields form={form} onChange={onChange} dictionary={dictionary} />
      </div>
    );
  }

  const hasRange = weapon.properties.includes('thrown') || weapon.properties.includes('ammunition');
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t.weaponCategory}
          value={weapon.category}
          options={(['simple', 'martial'] as const).map((value) => ({ value, label: t.weaponCategories[value] }))}
          onChange={(category) => setWeapon({ category })}
        />
        <SelectField
          label={t.weaponRange}
          value={weapon.range}
          options={(['melee', 'ranged'] as const).map((value) => ({ value, label: t.weaponRanges[value] }))}
          onChange={(range) => setWeapon({ range })}
        />
        <TextField label={t.damageDice} value={weapon.dice} onChange={(dice) => setWeapon({ dice })} maxLength={20} />
        <SelectField
          label={t.damageType}
          value={weapon.damageType}
          options={DAMAGE_TYPES.map((type) => ({ value: type, label: vocabulary.damageTypes[type] }))}
          onChange={(damageType) => setWeapon({ damageType })}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t.properties}</legend>
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-3">
          {WEAPON_PROPERTIES.map((property) => (
            <Checkbox key={property} checked={weapon.properties.includes(property)} onChange={(on) => toggleProperty(property, on)} label={vocabulary.weaponProperties[property]} />
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        {weapon.properties.includes('versatile') && <TextField label={t.versatileDice} value={weapon.versatileDice} onChange={(versatileDice) => setWeapon({ versatileDice })} maxLength={20} />}
        {hasRange && (
          <>
            <NumberField label={t.normalRange} value={weapon.normalRange} min={5} max={10000} onChange={(value) => value !== null && setWeapon({ normalRange: value })} />
            <NumberField label={t.longRange} value={weapon.longRange} min={5} max={10000} onChange={(value) => value !== null && setWeapon({ longRange: value })} />
          </>
        )}
        {weapon.properties.includes('ammunition') && (
          <SelectField
            label={t.ammunition}
            value={weapon.ammunition}
            options={AMMUNITION_SLUGS.map((slug) => ({ value: slug, label: vocabulary.ammunition[slug] }))}
            onChange={(ammunition) => setWeapon({ ammunition })}
          />
        )}
        <SelectField label={t.mastery} value={weapon.mastery} options={WEAPON_MASTERIES.map((mastery) => ({ value: mastery, label: vocabulary.masteries[mastery] }))} onChange={(mastery) => setWeapon({ mastery })} />
      </div>
      <TextField label={t.note} value={weapon.note} onChange={(note) => setWeapon({ note })} rows={2} maxLength={400} />
      <div className="grid gap-4 sm:grid-cols-2">
        <DurabilityFields form={form} onChange={onChange} dictionary={dictionary} />
      </div>
    </div>
  );
}

/** Item condition house rule (phase L): wear and repair of weapons and armor */
function DurabilityFields({ form, onChange, dictionary }: ItemFieldsProps) {
  const t = dictionary.itemConditions;
  return (
    <>
      <NumberField label={t.durability} hint={t.durabilityHint} value={form.durabilityUses} min={1} max={10000} optional disabled={form.indestructible} onChange={(durabilityUses) => onChange({ durabilityUses })} />
      <SelectField
        label={t.material}
        value={form.material}
        options={(['auto', ...REPAIR_MATERIALS] as const).map((value) => ({ value, label: t.materials[value] }))}
        onChange={(material) => onChange({ material })}
      />
      <Checkbox className="sm:col-span-2" checked={form.indestructible} onChange={(indestructible) => onChange({ indestructible })} label={t.indestructible} />
    </>
  );
}

/** Dice such as 1d8, or a flat amount such as the Blowgun's 1 */
const validDamage = (dice: string): boolean => /^[1-9][0-9]?$/.test(dice.trim()) || averageOfDice(dice) !== null;

export function itemProblem(form: ItemForm, dictionary: TranslationDictionary): string | null {
  const t = dictionary.contentWizard.item;
  if (form.itemKind !== 'weapon') return null;
  const weapon = form.weapon;
  if (!validDamage(weapon.dice)) return t.diceInvalid;
  if (weapon.properties.includes('versatile') && !validDamage(weapon.versatileDice)) return t.diceInvalid;
  if ((weapon.properties.includes('thrown') || weapon.properties.includes('ammunition')) && weapon.longRange < weapon.normalRange) return t.rangeInvalid;
  return null;
}
