/**
 * Rules values of one SRD entry for platform admins (plan
 * 20261214_plan_content_images_and_srd_editing.md, phase I2): the field
 * components of the content wizard, shown as sections one below the other
 * instead of wizard steps, with choices from the SRD alone (no campaign).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/content';
import { localize, type ContentKind } from '../../../lib/srd/content';
import { parseContentData, type ContentDataByKind } from '../../../lib/srd/schema';
import { fetchSrdEntry } from '../../../lib/srd/client';
import type { SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import type { SrdName } from '../../../lib/srd/load';
import type { CreatureForm, WizardKind } from '../../../lib/campaignContent/drafts';
import type { ContentDraft } from './draft';
import { CreatureAbilityFields, CreatureSectionFields, CreatureTypeFields, CreatureVitalsFields } from './CreatureFields';
import { ItemBasicsFields, itemBaseOptions, ItemPropertiesFields, SpellBasicsFields, SpellMechanicsFields } from './SpellItemFields';
import {
  BackgroundFields,
  ClassCoreFields,
  ClassProficiencyFields,
  ClassProgressionFields,
  ClassSpellcastingFields,
  FeatFields,
  FeatureListFields,
  SpeciesFields,
  SubclassClassField,
  type ClassChoice,
  type FeatChoice,
} from './OptionFields';
import { statBlockChoices } from './statBlockRefs';
import { gearChoices, StartingEquipmentFields, ToolProficiencyFields } from './GearFields';

/** Wizard kind of an SRD kind; languages have no rules values */
export function srdWizardKind(kind: ContentKind): Exclude<WizardKind, 'commoner'> | null {
  if (kind === 'monster') return 'creature';
  if (kind === 'language') return null;
  return kind;
}

interface SrdMechanicsFieldsProps {
  kind: Exclude<WizardKind, 'commoner'>;
  draft: ContentDraft;
  onChange: (draft: ContentDraft) => void;
  lang: string;
  dictionary: TranslationDictionary;
  srd: readonly SrdIndexEntry[];
  srdLanguages: readonly SrdName[];
}

/** Rules data of another SRD entry (the class of a subclass, the feat of a background) */
function useSrdData<K extends 'class' | 'feat'>(kind: K, slug: string | null): ContentDataByKind[K] | null {
  const [state, setState] = useState<{ slug: string; data: ContentDataByKind[K] | null } | null>(null);
  useEffect(() => {
    if (!slug) return;
    let active = true;
    fetchSrdEntry(kind, slug)
      .then((entry) => active && setState({ slug, data: parseContentData(kind, entry.data) }))
      .catch((err) => console.error('[admin-srd] Loading a related entry failed:', err));
    return () => {
      active = false;
    };
  }, [kind, slug]);
  return state && state.slug === slug ? state.data : null;
}

const namedChoices = (srd: readonly SrdIndexEntry[], of: ContentKind, lang: string) =>
  srd
    .filter((entry) => entry.kind === of)
    .map((entry) => ({ value: entry.slug, label: localize(entry.name, lang) }))
    .sort((a, b) => a.label.localeCompare(b.label, lang));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-lg border border-line-subtle bg-surface-sunken p-4">
      <h4 className="text-sm font-semibold text-heading">{title}</h4>
      {children}
    </section>
  );
}

export default function SrdMechanicsFields({ kind, draft, onChange, lang, dictionary, srd, srdLanguages }: SrdMechanicsFieldsProps) {
  const t = dictionary.contentWizard;
  const set =
    <K extends keyof ContentDraft>(key: K) =>
    (patch: Partial<ContentDraft[K]>) =>
      onChange({ ...draft, [key]: { ...(draft[key] as object), ...patch } });
  const refs = useMemo(() => statBlockChoices(srd, srdLanguages, null, lang), [srd, srdLanguages, lang]);
  const gear = useMemo(() => gearChoices(srd, null, refs), [srd, refs]);
  const classChoices: ClassChoice[] = useMemo(() => namedChoices(srd, 'class', lang), [srd, lang]);
  const spellOptions = useMemo(() => namedChoices(srd, 'spell', lang), [srd, lang]);
  const itemBases = useMemo(() => itemBaseOptions(srd, lang), [srd, lang]);
  const subclassClass = useSrdData('class', kind === 'subclass' ? draft.subclass.classRef || null : null);
  const backgroundFeat = useSrdData('feat', kind === 'background' ? draft.background.feat || null : null);
  const featChoices: FeatChoice[] = srd
    .filter((entry) => entry.kind === 'feat' && entry.facts.category === 'origin')
    .map((entry) => ({
      value: entry.slug,
      label: localize(entry.name, lang),
      variants: entry.slug === draft.background.feat && backgroundFeat?.variants ? backgroundFeat.variants.map((variant) => ({ key: variant.key, label: localize(variant.name, lang) })) : null,
    }));

  switch (kind) {
    case 'creature': {
      const fields = { form: draft.creature, onChange: set('creature') as (patch: Partial<CreatureForm>) => void, lang, dictionary, refs };
      return (
        <div className="space-y-4">
          <Section title={t.steps.basics}>
            <CreatureTypeFields {...fields} />
          </Section>
          <Section title={t.steps.statistics}>
            <CreatureVitalsFields {...fields} />
          </Section>
          <Section title={t.steps.abilities}>
            <CreatureAbilityFields {...fields} />
          </Section>
          <Section title={t.steps.actions}>
            <CreatureSectionFields {...fields} />
          </Section>
        </div>
      );
    }
    case 'spell':
      return (
        <div className="space-y-4">
          <Section title={t.steps.basics}>
            <SpellBasicsFields form={draft.spell} onChange={set('spell')} dictionary={dictionary} classes={classChoices} />
          </Section>
          <Section title={t.steps.mechanics}>
            <SpellMechanicsFields form={draft.spell} onChange={set('spell')} dictionary={dictionary} itemConditions={false} />
          </Section>
        </div>
      );
    case 'item':
      return (
        <div className="space-y-4">
          <Section title={t.steps.basics}>
            <ItemBasicsFields form={draft.item} onChange={set('item')} dictionary={dictionary} spells={spellOptions} bases={itemBases} lang={lang} />
          </Section>
          {draft.item.itemKind !== 'gear' && (
            <Section title={t.steps.properties}>
              <ItemPropertiesFields form={draft.item} onChange={set('item')} dictionary={dictionary} />
            </Section>
          )}
        </div>
      );
    case 'class': {
      const fields = { form: draft.class, onChange: set('class'), dictionary };
      return (
        <div className="space-y-4">
          <Section title={t.steps.basics}>
            <ClassCoreFields {...fields} />
          </Section>
          <Section title={t.steps.proficiencies}>
            <ClassProficiencyFields {...fields} gear={gear} />
          </Section>
          <Section title={t.steps.equipment}>
            <StartingEquipmentFields equipment={draft.class.equipment} onChange={(equipment) => set('class')({ equipment })} tools={draft.class.tools} choices={gear} dictionary={dictionary} />
          </Section>
          <Section title={t.steps.spellcasting}>
            <ClassSpellcastingFields {...fields} />
          </Section>
          <Section title={t.steps.progression}>
            <ClassProgressionFields {...fields} />
          </Section>
          <Section title={t.steps.features}>
            <FeatureListFields features={draft.class.features} onChange={(features) => set('class')({ features })} levelMode={{ type: 'multi' }} dictionary={dictionary} />
          </Section>
        </div>
      );
    }
    case 'subclass': {
      const levels = subclassClass ? subclassClass.subclassFeatureLevels : null;
      return (
        <div className="space-y-4">
          <Section title={t.steps.basics}>
            <SubclassClassField form={draft.subclass} onChange={set('subclass')} dictionary={dictionary} classes={classChoices} classLevels={levels} />
          </Section>
          <Section title={t.steps.features}>
            <FeatureListFields
              features={draft.subclass.features}
              onChange={(features) => set('subclass')({ features })}
              levelMode={levels ? { type: 'select', levels } : { type: 'single' }}
              dictionary={dictionary}
            />
          </Section>
        </div>
      );
    }
    case 'species':
      return (
        <div className="space-y-4">
          <Section title={t.steps.basics}>
            <SpeciesFields form={draft.species} onChange={set('species')} dictionary={dictionary} />
          </Section>
          <Section title={t.steps.traits}>
            <FeatureListFields features={draft.species.traits} onChange={(traits) => set('species')({ traits })} levelMode={{ type: 'single' }} dictionary={dictionary} />
          </Section>
        </div>
      );
    case 'background':
      return (
        <div className="space-y-4">
          <Section title={t.steps.basics}>
            <BackgroundFields form={draft.background} onChange={set('background')} dictionary={dictionary} feats={featChoices} choice={false} />
          </Section>
          <Section title={t.steps.toolsEquipment}>
            <div className="space-y-6">
              <ToolProficiencyFields tools={draft.background.tools} onChange={(tools) => set('background')({ tools })} choices={gear} dictionary={dictionary} />
              <StartingEquipmentFields equipment={draft.background.equipment} onChange={(equipment) => set('background')({ equipment })} tools={draft.background.tools} choices={gear} dictionary={dictionary} />
            </div>
          </Section>
        </div>
      );
    case 'feat':
      return (
        <div className="space-y-4">
          <Section title={t.steps.basics}>
            <FeatFields form={draft.feat} onChange={set('feat')} dictionary={dictionary} />
          </Section>
          <Section title={t.steps.benefits}>
            <FeatureListFields features={draft.feat.benefits} onChange={(benefits) => set('feat')({ benefits })} levelMode={{ type: 'none' }} dictionary={dictionary} />
          </Section>
        </div>
      );
  }
}
