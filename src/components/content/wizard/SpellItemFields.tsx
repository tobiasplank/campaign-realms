/**
 * Form parts of spells and items (SpellForm, ItemForm in
 * src/lib/campaignContent/drafts.ts).
 */
import Checkbox from '../../base/Checkbox';
import NumberField from '../../base/NumberField';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Button from '../../base/Button';
import Tag from '../../base/Tag';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/items';
import '../../../i18n/parts/vocabulary';
import { formatMessage } from '../../../lib/ui/format';
import { refKey } from '../../../lib/rules/srd521/content';
import {
  ARMOR_TRAINING,
  DAMAGE_TYPES,
  ITEM_RARITIES,
  SPELL_COMPONENTS,
  SPELL_REPAIR_STAGES_MAX,
  SPELL_SCHOOLS,
  type SpellRepair,
  WEAPON_MASTERIES,
  WEAPON_PROPERTIES,
  type WeaponProperty,
} from '../../../lib/srd/schema';
import { AMMUNITION_SLUGS, averageOfDice, ITEM_FORM_KINDS, ITEM_USE_KINDS,
  ITEM_LIGHT_FUELS, itemTakesWeaponBonus, spellFactsProblem, withItemBase, type ItemForm, type SpellForm } from '../../../lib/campaignContent/drafts';
import { srdEntry } from '../../../lib/srd/entries';
import { parseContentData } from '../../../lib/srd/schema';
import { showToast } from '../../../lib/ui/toast';
import { compareLabels } from '../../../lib/ui/collate';
import { localize } from '../../../lib/srd/content';
import type { SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import { CONSUME_VERBS, COUNTER_RECHARGES, CURABLE_CONDITIONS, ITEM_SLOTS, MATERIAL_GRADES, isRegain, type ItemSlot } from '../../../lib/srd/schema';
import ComboboxField, { type ComboboxOption } from '../../base/ComboboxField';
import { MATERIAL_POINTS } from '../../../lib/items/materials';
import type { ClassChoice } from './OptionFields';
import SpellFactsFields from './SpellFactsFields';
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

/** `text`: the campaign spell's own description, which the numbers are read from while none are entered */
export function SpellMechanicsFields({ form, text, onChange, dictionary, itemConditions }: SpellFieldsProps & { itemConditions: boolean; text?: string }) {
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
      <SpellFactsFields facts={form.facts} text={text} onChange={(facts) => onChange({ facts })} dictionary={dictionary} />
      {itemConditions && <SpellRepairFields form={form} onChange={onChange} dictionary={dictionary} />}
    </div>
  );
}

/** Repair power of a campaign spell; only while the campaign plays with item conditions (house rule) */
function SpellRepairFields({ form, onChange, dictionary }: SpellFieldsProps) {
  const t = dictionary.contentWizard.spell.repair;
  const repair = form.repair;
  const set = (patch: Partial<SpellRepair>) => repair && onChange({ repair: { ...repair, ...patch } });
  return (
    <fieldset className="space-y-3 border-t border-line-subtle pt-4">
      <legend className="sr-only">{t.title}</legend>
      <div className="flex flex-wrap items-center gap-2">
        <Toggle checked={repair !== null} onChange={(on) => onChange({ repair: on ? { stages: 1, aboveDefault: false, broken: false } : null })} label={t.title} />
        <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
      </div>
      <p className="text-2xs text-fg-faint">{t.hint}</p>
      {repair && (
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField label={t.stages} value={repair.stages} min={1} max={SPELL_REPAIR_STAGES_MAX} onChange={(stages) => stages !== null && set({ stages })} />
          <div className="space-y-2">
            <Checkbox checked={repair.aboveDefault} onChange={(aboveDefault) => set({ aboveDefault })} label={t.aboveDefault} />
            <Checkbox checked={repair.broken} onChange={(broken) => set({ broken })} label={t.broken} />
          </div>
        </div>
      )}
    </fieldset>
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
  const facts = form.facts ? spellFactsProblem(form.facts) : null;
  if (facts) return t.facts.problems[facts];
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

export function ItemBasicsFields({ form, onChange, dictionary, spells = [], bases = [], lang = 'en' }: ItemFieldsProps & { spells?: readonly ComboboxOption[]; bases?: readonly ItemBaseOption[]; lang?: string }) {
  const t = dictionary.contentWizard.item;
  const vocabulary = dictionary.vocabulary;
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
      {form.itemKind === 'gear' && <ItemUseFields form={form} onChange={onChange} dictionary={dictionary} />}
      <Toggle checked={form.magic} onChange={(magic) => onChange({ magic })} label={t.magic} />
      {form.magic && (
        <div className="space-y-4 rounded-xl border border-line-subtle realm-surface p-4">
          <SelectField label={t.rarity} value={form.rarity} options={ITEM_RARITIES.map((rarity) => ({ value: rarity, label: vocabulary.rarities[rarity] }))} onChange={(rarity) => onChange({ rarity })} />
          <Checkbox checked={form.attunement} onChange={(attunement) => onChange({ attunement })} label={t.attunement} />
          {form.attunement && (
            <TextField label={t.attunementNote} value={form.attunementNote} onChange={(attunementNote) => onChange({ attunementNote })} hint={t.attunementNoteHint} maxLength={200} />
          )}
          {/* Here, not in the properties: "Weapon, +2" starts as gear until its base gives it weapon data */}
          <ItemBaseField form={form} onChange={onChange} dictionary={dictionary} bases={bases} lang={lang} />
          <div className="grid gap-4 sm:grid-cols-2">
            {itemTakesWeaponBonus(form) && (
              <NumberField label={t.bonusWeapon} hint={t.bonusWeaponHint} value={form.bonusWeapon || null} min={1} max={5} optional onChange={(bonus) => onChange({ bonusWeapon: bonus ?? 0 })} />
            )}
            <NumberField label={t.bonusArmorClass} hint={t.bonusArmorClassHint} value={form.bonusArmorClass || null} min={1} max={5} optional onChange={(bonus) => onChange({ bonusArmorClass: bonus ?? 0 })} />
            {form.bonusArmorClass > 0 && <Checkbox className="sm:col-span-2" checked={form.bonusUnarmored} onChange={(bonusUnarmored) => onChange({ bonusUnarmored })} label={t.bonusUnarmored} />}
            <NumberField label={t.bonusSaves} value={form.bonusSaves || null} min={1} max={5} optional onChange={(bonus) => onChange({ bonusSaves: bonus ?? 0 })} />
            <NumberField label={t.unarmoredBase} hint={t.unarmoredBaseHint} value={form.unarmoredBase || null} min={11} max={20} optional onChange={(value) => onChange({ unarmoredBase: value ?? 0 })} />
            <NumberField label={t.bonusSpellAttack} value={form.bonusSpellAttack || null} min={1} max={5} optional onChange={(bonus) => onChange({ bonusSpellAttack: bonus ?? 0 })} />
            <NumberField label={t.bonusSpellDc} value={form.bonusSpellDc || null} min={1} max={5} optional onChange={(bonus) => onChange({ bonusSpellDc: bonus ?? 0 })} />
          </div>
          <ItemSpellFields form={form} onChange={onChange} dictionary={dictionary} spells={spells} />
        </div>
      )}
    </div>
  );
}

/** An SRD weapon or armor a magic item can be built on (`category` of the SRD index) */
export interface ItemBaseOption {
  value: string;
  label: string;
  category: 'weapon' | 'armor';
}

/** SRD weapons and armor a magic item can be built on (plan 20261217_plan_srd_magic_items.md, M2) */
export function itemBaseOptions(srd: readonly SrdIndexEntry[], lang: string, skip: (slug: string) => boolean = () => false): ItemBaseOption[] {
  return srd
    .flatMap((entry): ItemBaseOption[] => {
      const category = entry.facts.category;
      return entry.kind === 'item' && (category === 'weapon' || category === 'armor') && !skip(entry.slug) ? [{ value: entry.slug, label: localize(entry.name, lang), category }] : [];
    })
    .sort((a, b) => compareLabels(a.label, b.label, lang));
}

/**
 * The mundane weapon or armor of a magic item (plan
 * 20261217_plan_srd_magic_items.md, M2): choosing one takes its values, so a
 * "Weapon, +2" or an Elven Chain becomes a Longsword +2 or a Chain Shirt.
 */
function ItemBaseField({ form, onChange, dictionary, bases, lang }: ItemFieldsProps & { bases: readonly ItemBaseOption[]; lang: string }) {
  const t = dictionary.contentWizard.item;
  // "Weapon, +2" has no weapon data of its own: its magic kind says what the base is
  const category = itemTakesWeaponBonus(form) ? 'weapon' : form.itemKind === 'armor' || form.magicKind === 'armor' ? 'armor' : null;
  const options = bases.filter((option) => option.category === category);
  if (options.length === 0) return null;
  const choose = (slug: string) => {
    if (!slug) {
      onChange({ kept: withItemBase(form, null, null, lang).kept });
      return;
    }
    // The choice goes into an encrypted draft, so no address names it ([SEC-1])
    srdEntry('item', slug)
      .then((entry) => {
        const data = entry && parseContentData('item', entry.data);
        if (!data) throw new Error('invalid base item data');
        const next = withItemBase(form, slug, data, lang);
        onChange({ itemKind: next.itemKind, weapon: next.weapon, armor: next.armor, weight: next.weight, kept: next.kept });
      })
      .catch((err: unknown) => {
        console.error('[content] Loading the base item failed:', err);
        showToast(t.baseFailed, 'danger');
      });
  };
  return (
    <SelectField
      label={t.base}
      hint={t.baseHint}
      value={form.kept.base ?? ''}
      options={[{ value: '', label: t.baseNone }, ...options.map(({ value, label }) => ({ value, label }))]}
      onChange={choose}
    />
  );
}

export function ItemPropertiesFields({ form, onChange, dictionary }: ItemFieldsProps) {
  const t = dictionary.contentWizard.item;
  const vocabulary = dictionary.vocabulary;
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

/** How gear is used on the character sheet: nothing (roleplay), used up, worn or held, or a container */
function ItemUseFields({ form, onChange, dictionary }: ItemFieldsProps) {
  const t = dictionary.contentWizard.item.use;
  const slots = dictionary.characters.equipment.slots;
  const conditions = dictionary.itemConditions;
  const toggleSlot = (slot: ItemSlot, on: boolean) => onChange({ useSlots: on ? ITEM_SLOTS.filter((other) => other === slot || form.useSlots.includes(other)) : form.useSlots.filter((other) => other !== slot) });
  return (
    <div className="space-y-4 rounded-xl border border-line-subtle realm-surface p-4">
      <SelectField label={t.kind} value={form.useKind} hint={t.kinds[form.useKind].hint} options={ITEM_USE_KINDS.map((kind) => ({ value: kind, label: t.kinds[kind].label }))} onChange={(useKind) => onChange({ useKind })} />
      {form.useKind === 'consume' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label={t.verb} value={form.useVerb} options={CONSUME_VERBS.map((verb) => ({ value: verb, label: dictionary.characters.equipment.verbs[verb] }))} onChange={(useVerb) => onChange({ useVerb })} />
          <TextField label={t.heal} value={form.useHeal} onChange={(useHeal) => onChange({ useHeal })} hint={t.healHint} maxLength={20} />
          <TextField label={t.doses} value={form.useDoses} onChange={(useDoses) => onChange({ useDoses })} hint={t.dosesHint} maxLength={20} />
          <ComboboxField
            label={t.cures}
            searchLabel={t.cures}
            options={CURABLE_CONDITIONS.map((condition) => ({ value: condition, label: dictionary.vocabulary.conditions[condition] }))}
            value={form.useCures}
            onChange={(cures) => onChange({ useCures: CURABLE_CONDITIONS.filter((condition) => cures.includes(condition)) })}
            clearLabel={dictionary.ui.clearSearch}
            removeLabel={t.curesRemove}
            noMatches={dictionary.ui.noMatches}
          />
          <NumberField label={t.food} value={form.useFood} min={0} max={64} step={0.05} hint={t.foodHint} onChange={(value) => onChange({ useFood: value ?? 0 })} />
          <NumberField label={t.water} value={form.useWater} min={0} max={64} step={0.05} hint={t.waterHint} onChange={(value) => onChange({ useWater: value ?? 0 })} />
        </div>
      )}
      {form.useKind === 'container' && <NumberField label={t.capacity} value={form.useCapacity} min={1} max={10000} onChange={(value) => value !== null && onChange({ useCapacity: value })} />}
      {form.useKind === 'light' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField label={t.lightHours} hint={t.lightHoursHint} value={form.useLightHours} min={0.25} max={24} step={0.25} onChange={(value) => value !== null && onChange({ useLightHours: value })} />
          <SelectField label={t.lightFuel} hint={t.lightFuelHint} value={form.useLightFuel} options={ITEM_LIGHT_FUELS.map((fuel) => ({ value: fuel, label: t.lightFuels[fuel] }))} onChange={(useLightFuel) => onChange({ useLightFuel })} />
        </div>
      )}
      {form.useKind === 'vessel' && <NumberField label={t.liquidCapacity} hint={t.liquidCapacityHint} value={form.useLiquidCapacity} min={0.25} max={1000} step={0.25} onChange={(value) => value !== null && onChange({ useLiquidCapacity: value })} />}
      {(form.useKind === 'wear' || form.useKind === 'container' || form.useKind === 'light' || form.useKind === 'vessel' || (form.useKind === 'consume' && form.useVerb === 'throw')) && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-fg">{form.useKind === 'wear' ? t.slots : form.useKind === 'light' ? t.lightSlots : form.useKind === 'consume' ? t.thrownSlots : t.containerSlots}</legend>
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-3">
            {ITEM_SLOTS.map((slot) => (
              <Checkbox key={slot} checked={form.useSlots.includes(slot)} onChange={(on) => toggleSlot(slot, on)} label={slots[slot]} />
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-4 border-t border-line-subtle pt-4 sm:grid-cols-2">
        {form.useKind !== 'vessel' && <NumberField label={t.contains} hint={t.containsHint} value={form.useContains} min={0} max={1000} step={0.25} onChange={(value) => onChange({ useContains: value ?? 0 })} />}
        <NumberField label={t.length} hint={t.lengthHint} value={form.useLength} min={0} max={10000} onChange={(value) => onChange({ useLength: value ?? 0 })} />
      </div>
      <div className="grid gap-4 border-t border-line-subtle pt-4 sm:grid-cols-3">
        <SelectField
          label={conditions.repairsAs}
          hint={conditions.repairsAsHint}
          value={form.repairsMaterial}
          options={(['none', ...REPAIR_MATERIALS] as const).map((value) => ({ value, label: value === 'none' ? conditions.repairsNone : conditions.materials[value] }))}
          onChange={(repairsMaterial) => onChange({ repairsMaterial })}
        />
        {form.repairsMaterial !== 'none' && (
          <>
            <SelectField
              label={conditions.repairsGrade}
              value={form.repairsGrade}
              options={MATERIAL_GRADES.map((value) => ({ value, label: conditions.materialGrades[value] }))}
              onChange={(repairsGrade) => onChange({ repairsGrade, repairsPoints: MATERIAL_POINTS[repairsGrade] })}
            />
            <NumberField label={conditions.repairsPoints} value={form.repairsPoints} min={1} max={10000} onChange={(value) => value !== null && onChange({ repairsPoints: value })} />
          </>
        )}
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
  const regain = form.chargesRegain.replace(/\s+/g, '');
  if (form.magic && form.chargesMax !== null && regain && !isRegain(regain)) return t.spells.regainInvalid;
  if (form.itemKind === 'gear') {
    if (form.useKind === 'consume' && form.useHeal.trim() && !validDamage(form.useHeal)) return t.diceInvalid;
    if (form.useKind === 'consume' && form.useDoses.trim() && averageOfDice(form.useDoses) === null) return t.diceInvalid;
    if (form.useKind === 'wear' && form.useSlots.length === 0) return t.use.slotsMissing;
    return null;
  }
  if (form.itemKind !== 'weapon') return null;
  const weapon = form.weapon;
  if (!validDamage(weapon.dice)) return t.diceInvalid;
  if (weapon.properties.includes('versatile') && !validDamage(weapon.versatileDice)) return t.diceInvalid;
  if ((weapon.properties.includes('thrown') || weapon.properties.includes('ammunition')) && weapon.longRange < weapon.normalRange) return t.rangeInvalid;
  return null;
}

/** Magic items: charges and the spells the item casts (at will or for charges) */
function ItemSpellFields({ form, onChange, dictionary, spells }: ItemFieldsProps & { spells: readonly ComboboxOption[] }) {
  const t = dictionary.contentWizard.item.spells;
  const setSpell = (index: number, patch: Partial<ItemForm['itemSpells'][number]>) => onChange({ itemSpells: form.itemSpells.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)) });
  const labelOf = (value: string) => spells.find((option) => option.value === value)?.label ?? null;
  return (
    <div className="space-y-4 border-t border-line-subtle pt-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField label={t.charges} hint={t.chargesHint} value={form.chargesMax} min={1} max={100} optional onChange={(chargesMax) => onChange({ chargesMax })} />
        {form.chargesMax !== null && (
          <SelectField label={t.recharge} value={form.chargesRecharge} options={COUNTER_RECHARGES.map((value) => ({ value, label: t.recharges[value] }))} onChange={(chargesRecharge) => onChange({ chargesRecharge })} />
        )}
        {form.chargesMax !== null && <TextField label={t.regain} hint={t.regainHint} value={form.chargesRegain} onChange={(chargesRegain) => onChange({ chargesRegain })} maxLength={12} />}
        {form.itemSpells.length > 0 && (
          <NumberField label={t.saveDc} hint={t.saveDcHint} value={form.spellSaveDc} min={8} max={30} optional onChange={(spellSaveDc) => onChange({ spellSaveDc })} />
        )}
      </div>
      <ComboboxField
        label={t.list}
        hint={t.listHint}
        options={spells}
        value={[...new Set(form.itemSpells.map((entry) => entry.spell))]}
        onChange={(refs) =>
          // A spell may stay several times, once per cost (Wand of Fireballs: level 3 to 5 for 1 to 3 charges)
          onChange({
            itemSpells: [
              ...form.itemSpells.filter((entry) => refs.includes(entry.spell)),
              ...refs.filter((spell) => !form.itemSpells.some((entry) => entry.spell === spell)).map((spell) => ({ spell, atWill: form.chargesMax === null, charges: 1, level: null })),
            ],
          })
        }
        labelOf={labelOf}
        searchLabel={t.search}
        clearLabel={dictionary.ui.clearSearch}
        removeLabel={t.remove}
        noMatches={t.noMatches}
        max={20}
      />
      {form.itemSpells.length > 0 && (
        <ul className="space-y-3">
          {form.itemSpells.map((entry, index) => (
            <li key={`${entry.spell}-${index}`} className="grid items-end gap-3 rounded-lg border border-line-subtle bg-surface-sunken p-3 sm:grid-cols-3">
              <p className="text-sm font-semibold text-fg sm:col-span-3">{labelOf(entry.spell) ?? entry.spell}</p>
              <SegmentedControl
                label={t.mode}
                value={entry.atWill || form.chargesMax === null ? 'atWill' : 'charges'}
                onChange={(mode) => setSpell(index, { atWill: mode === 'atWill' })}
                options={[
                  { value: 'atWill', label: t.atWill },
                  ...(form.chargesMax !== null ? [{ value: 'charges', label: t.byCharges }] : []),
                ]}
              />
              {!entry.atWill && form.chargesMax !== null && (
                <NumberField label={t.cost} value={entry.charges} min={1} max={100} onChange={(charges) => charges !== null && setSpell(index, { charges })} />
              )}
              <NumberField label={t.level} hint={t.levelHint} value={entry.level} min={0} max={9} optional onChange={(level) => setSpell(index, { level })} />
              <div className="flex flex-wrap gap-2 sm:col-span-3">
                {!entry.atWill && form.chargesMax !== null && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    icon="plus"
                    onClick={() => onChange({ itemSpells: [...form.itemSpells.slice(0, index + 1), { ...entry, charges: entry.charges + 1, level: entry.level === null ? null : Math.min(9, entry.level + 1) }, ...form.itemSpells.slice(index + 1)] })}
                  >
                    {t.addCost}
                  </Button>
                )}
                {form.itemSpells.filter((other) => other.spell === entry.spell).length > 1 && (
                  <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => onChange({ itemSpells: form.itemSpells.filter((_, at) => at !== index) })}>
                    {t.removeCost}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
