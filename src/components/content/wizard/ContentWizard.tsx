/**
 * ContentWizard (phase 10.4): creates and edits campaign content of the
 * kinds NPC, creature, spell and item. Everything is encrypted in the
 * browser; the server only sees kind, visibility, sizes and timestamps.
 *
 * - The wizard writes in one language: the user's language for new content,
 *   the language an entry was written in when editing it.
 * - Creatures can start from an SRD monster. As a variant they take the
 *   original's place in the campaign (lineage `srd:monster:<slug>` plus a
 *   manifest override).
 * - NPCs are two rows of one lineage: the profile (party once revealed) and
 *   the DM part (always DM roles only) with motives, secrets, notes and an
 *   optional stat block.
 * - Nothing is saved before the last step; payloads are checked with the
 *   strict parser first.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import Icon, { type IconName } from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import StatBlock from '../StatBlock';
import {
  CreatureAbilityFields,
  creatureProblem,
  CreatureSectionFields,
  CreatureTypeFields,
  CreatureVitalsFields,
  fetchMonster,
  TemplatePicker,
  type MonsterTemplate,
} from './CreatureFields';
import { ItemBasicsFields, itemProblem, ItemPropertiesFields, SpellBasicsFields, SpellMechanicsFields, spellProblem } from './SpellItemFields';
import { clearEditTarget, getEditTarget } from './handoff';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { localize, type LocalizedText } from '../../../lib/srd/content';
import type { ItemData, MonsterData, NpcGmData, NpcProfileData, SpellData } from '../../../lib/srd/schema';
import type { CampaignContentVisibility } from '../../../types/database.types';
import { saveCampaignContent, type ContentHandle } from '../../../lib/campaignContent/client';
import { loadCampaignLibrary, saveWithRetry, updateRulesetManifest, type CampaignLibrary } from '../../../lib/campaignContent/library';
import { parseContentPayload, type EntryPayload } from '../../../lib/campaignContent/payload';
import { restoreSrdEntries, srdKey, type SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import {
  blankCreature,
  blankItem,
  blankNpc,
  blankSpell,
  creatureFromMonster,
  creatureToMonster,
  entryPayload,
  itemFromData,
  itemToData,
  npcFromData,
  npcGmData,
  npcProfileData,
  payloadLanguage,
  spellFromData,
  spellToData,
  WIZARD_KINDS,
  type CreatureForm,
  type ItemForm,
  type NpcForm,
  type SpellForm,
  type WizardKind,
} from '../../../lib/campaignContent/drafts';

export type WizardMode = { type: 'new'; template: string | null; variant: boolean } | { type: 'edit' };

interface ContentWizardProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Kind of new content; null on the edit page (the stored row decides) */
  kind: WizardKind | null;
  mode: WizardMode;
  /** SRD monsters (templates) and classes (spell lists) */
  srd: SrdIndexEntry[];
  cancelHref: string;
}

interface ContentDraft {
  name: string;
  description: string;
  visibility: CampaignContentVisibility;
  /** Slug of the SRD monster the stat block started from */
  template: string | null;
  /** New creatures: replace the template in this campaign */
  variant: boolean;
  creature: CreatureForm;
  spell: SpellForm;
  item: ItemForm;
  npc: NpcForm;
}

/** Stored rows of the content being edited */
interface Stored {
  lineageId: string;
  /** The entry, or the profile of an NPC */
  main: ContentHandle | null;
  /** The DM part of an NPC */
  gm: ContentHandle | null;
}

interface Session {
  kind: WizardKind;
  lang: string;
  keys: CampaignKeys;
  library: CampaignLibrary;
  stored: Stored | null;
  initial: ContentDraft;
}

const KIND_ICONS: Record<WizardKind, IconName> = { npc: 'user', creature: 'skull', spell: 'wand', item: 'package' };

const text = (value: LocalizedText | undefined, lang: string): string => (value ? localize(value, lang, ['en']) : '');

function blankDraft(kind: WizardKind, lang: string): ContentDraft {
  return {
    name: '',
    description: '',
    visibility: kind === 'creature' ? 'gm' : 'party',
    template: null,
    variant: false,
    creature: blankCreature(lang),
    spell: blankSpell(),
    item: blankItem(),
    npc: blankNpc(),
  };
}

const withTemplate = (draft: ContentDraft, template: MonsterTemplate, lang: string): ContentDraft => ({
  ...draft,
  template: template.slug,
  name: text(template.name, lang),
  description: text(template.description, lang),
  creature: creatureFromMonster(template.data, lang),
});

type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'missing' }
  | { kind: 'not-found' }
  | { kind: 'ready'; session: Session };

/** Opens the campaign and, when editing, the content named by the content area */
async function openSession(props: ContentWizardProps, identity: Identity): Promise<LoadState> {
  const keys = await ensureCampaignKeys(props.campaignId, identity);
  const library = await loadCampaignLibrary(props.campaignId, keys, identity);

  if (props.mode.type === 'new') {
    const kind = props.kind ?? 'creature';
    let initial = blankDraft(kind, props.lang);
    if (kind === 'creature' && props.mode.template) {
      try {
        // A second variant of the same SRD entry would push the first one out of the manifest
        const hasVariant = Object.hasOwn(library.ruleset.manifest.overrides, srdKey('monster', props.mode.template));
        initial = { ...withTemplate(initial, await fetchMonster(props.mode.template), props.lang), variant: props.mode.variant && !hasVariant };
      } catch (err) {
        // The template step stays open to pick another one
        console.error('[content] Loading the template failed:', err);
      }
    }
    return { kind: 'ready', session: { kind, lang: props.lang, keys, library, stored: null, initial } };
  }

  const id = getEditTarget(props.campaignId);
  if (!id) return { kind: 'missing' };
  const row = library.entries.find((entry) => entry.id === id);
  if (!row || !(WIZARD_KINDS as readonly string[]).includes(row.kind)) return { kind: 'not-found' };
  const kind = row.kind as WizardKind;

  if (kind === 'npc') {
    const profile = row.payload.data.part === 'gm' ? library.entries.find((entry) => entry.id === row.payload.data.profile) : row;
    if (!profile) return { kind: 'not-found' };
    const gm = library.entries.find((entry) => entry.kind === 'npc' && entry.payload.data.part === 'gm' && entry.payload.data.profile === profile.id);
    const lang = payloadLanguage(profile.payload, props.lang);
    const npc = npcFromData(
      profile.payload.data as unknown as NpcProfileData,
      gm ? (gm.payload.data as unknown as NpcGmData) : null,
      gm ? gm.payload.description : null,
      lang,
    );
    const initial: ContentDraft = {
      ...blankDraft(kind, lang),
      name: text(profile.payload.name, lang),
      description: text(profile.payload.description, lang),
      npc: { ...npc, revealed: profile.visibility === 'party' },
    };
    return {
      kind: 'ready',
      session: { kind, lang, keys, library, stored: { lineageId: profile.payload.lineageId, main: profile.handle, gm: gm?.handle ?? null }, initial },
    };
  }

  const lang = payloadLanguage(row.payload, props.lang);
  const data = row.payload.data;
  const initial: ContentDraft = {
    ...blankDraft(kind, lang),
    name: text(row.payload.name, lang),
    description: text(row.payload.description, lang),
    visibility: row.visibility,
    ...(kind === 'creature' ? { creature: creatureFromMonster(data as unknown as MonsterData, lang) } : {}),
    ...(kind === 'spell' ? { spell: spellFromData(data as unknown as SpellData, lang) } : {}),
    ...(kind === 'item' ? { item: itemFromData(data as unknown as ItemData, lang) } : {}),
  };
  return { kind: 'ready', session: { kind, lang, keys, library, stored: { lineageId: row.payload.lineageId, main: row.handle, gm: null }, initial } };
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

interface EditorProps {
  props: ContentWizardProps;
  identity: Identity;
  session: Session;
  dictionary: TranslationDictionary;
}

function Editor({ props, identity, session, dictionary }: EditorProps) {
  const t = dictionary.contentWizard;
  const { kind, lang, keys, library } = session;
  const [data, setData] = useState<ContentDraft>(session.initial);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  const [done, setDone] = useState(false);
  const stored = useRef<Stored | null>(session.stored);
  const initialJson = useMemo(() => JSON.stringify(session.initial), [session.initial]);
  const isNew = props.mode.type === 'new';

  const monsters = useMemo(() => props.srd.filter((entry) => entry.kind === 'monster'), [props.srd]);
  const classes = useMemo(() => props.srd.filter((entry) => entry.kind === 'class'), [props.srd]);

  useEffect(() => {
    if (done) window.location.assign(props.cancelHref);
  }, [done, props.cancelHref]);

  const update = (patch: Partial<ContentDraft>) => {
    setNotice(null);
    setData((current) => ({ ...current, ...patch }));
  };
  const setCreature = (patch: Partial<CreatureForm>) => setData((current) => ({ ...current, creature: { ...current.creature, ...patch } }));
  const setStatBlock = (patch: Partial<CreatureForm>) =>
    setData((current) => (current.npc.statBlock ? { ...current, npc: { ...current.npc, statBlock: { ...current.npc.statBlock, ...patch } } } : current));
  const setNpc = (patch: Partial<NpcForm>) => setData((current) => ({ ...current, npc: { ...current.npc, ...patch } }));
  const setSpell = (patch: Partial<SpellForm>) => setData((current) => ({ ...current, spell: { ...current.spell, ...patch } }));
  const setItem = (patch: Partial<ItemForm>) => setData((current) => ({ ...current, item: { ...current.item, ...patch } }));

  const variantKey = isNew && kind === 'creature' && data.variant && data.template ? srdKey('monster', data.template) : null;
  const templateHasVariant = (slug: string | null) => slug !== null && Object.hasOwn(library.ruleset.manifest.overrides, srdKey('monster', slug));

  const required = (field: string) => formatMessage(t.required, { field });
  const nameProblem = (draft: ContentDraft) => (draft.name.trim() ? null : required(t.fields.name));

  // -------------------------------------------------------------------------
  // Shared fields
  // -------------------------------------------------------------------------

  const nameAndDescription = (descriptionLabel = t.fields.description) => (
    <>
      <TextField label={t.fields.name} value={data.name} onChange={(name) => update({ name })} required maxLength={200} />
      <TextField label={descriptionLabel} value={data.description} onChange={(description) => update({ description })} hint={t.fields.descriptionHint} rows={6} maxLength={20000} />
    </>
  );

  const visibilityField = () => {
    const options: CampaignContentVisibility[] = session.initial.visibility === 'selected' ? ['party', 'gm', 'selected'] : ['party', 'gm'];
    return (
      <div className="space-y-1.5">
        <SegmentedControl<CampaignContentVisibility>
          label={t.fields.visibility}
          value={data.visibility}
          onChange={(visibility) => update({ visibility })}
          options={options.map((value) => ({ value, label: dictionary.contentManager.visibility[value] }))}
        />
        <p className="text-2xs text-fg-faint">{t.fields.visibilityHint}</p>
      </div>
    );
  };

  const header = (title: string, description?: string) => <WizardStepHeader title={title} description={description} />;

  // -------------------------------------------------------------------------
  // Stat block steps (creatures and NPC stat blocks)
  // -------------------------------------------------------------------------

  const statBlockSteps = (form: CreatureForm, onChange: (patch: Partial<CreatureForm>) => void, prefix: string, withEntryFields: boolean): WizardStep<ContentDraft>[] => {
    const fields = { form, onChange, lang, dictionary };
    const pick = (draft: ContentDraft) => (prefix ? draft.npc.statBlock : draft.creature);
    return [
      {
        key: `${prefix}basics`,
        label: t.steps.basics,
        validate: (draft) => (withEntryFields ? nameProblem(draft) : null) ?? (pick(draft) ? creatureProblem(pick(draft) as CreatureForm, 'type', dictionary) : null),
        render: () => (
          <div className="space-y-5">
            {header(t.steps.basics)}
            {withEntryFields && (
              <>
                {nameAndDescription()}
                {visibilityField()}
              </>
            )}
            <CreatureTypeFields {...fields} />
          </div>
        ),
      },
      {
        key: `${prefix}statistics`,
        label: t.steps.statistics,
        validate: (draft) => (pick(draft) ? creatureProblem(pick(draft) as CreatureForm, 'vitals', dictionary) : null),
        render: () => (
          <div className="space-y-5">
            {header(t.steps.statistics)}
            <CreatureVitalsFields {...fields} />
          </div>
        ),
      },
      {
        key: `${prefix}abilities`,
        label: t.steps.abilities,
        render: () => (
          <div className="space-y-5">
            {header(t.steps.abilities)}
            <CreatureAbilityFields {...fields} />
          </div>
        ),
      },
      {
        key: `${prefix}actions`,
        label: t.steps.actions,
        validate: (draft) => (pick(draft) ? creatureProblem(pick(draft) as CreatureForm, 'sections', dictionary) : null),
        render: () => (
          <div className="space-y-5">
            {header(t.steps.actions)}
            <CreatureSectionFields {...fields} />
          </div>
        ),
      },
    ];
  };

  // -------------------------------------------------------------------------
  // Steps per kind
  // -------------------------------------------------------------------------

  const steps: WizardStep<ContentDraft>[] = [];

  if (kind === 'creature') {
    if (isNew) {
      steps.push({
        key: 'template',
        label: t.steps.template,
        render: () => (
          <div className="space-y-5">
            {header(t.steps.template, t.template.intro)}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                size="sm"
                variant={data.template === null ? 'primary' : 'secondary'}
                icon="plus"
                onClick={() => update({ template: null, variant: false, name: '', description: '', creature: blankCreature(lang) })}
              >
                {t.template.blank}
              </Button>
              {data.template && <span className="text-xs text-fg-muted">{formatMessage(t.template.selected, { name: data.name })}</span>}
            </div>
            <TemplatePicker
              monsters={monsters}
              selected={data.template}
              locale={lang}
              dictionary={dictionary}
              onApply={(template) => setData((current) => ({ ...withTemplate(current, template, lang), variant: current.variant && !templateHasVariant(template.slug) }))}
            />
            {data.template && (
              <div className="space-y-2 rounded-xl border border-line-subtle bg-surface p-4">
                <Checkbox
                  checked={data.variant}
                  onChange={(variant) => update({ variant })}
                  label={t.template.variant}
                  description={t.template.variantHint}
                  disabled={templateHasVariant(data.template)}
                />
                {templateHasVariant(data.template) && <p className="text-2xs text-warning">{t.template.variantExists}</p>}
              </div>
            )}
          </div>
        ),
      });
    }
    steps.push(...statBlockSteps(data.creature, setCreature, '', true));
  }

  if (kind === 'npc') {
    const statBlock = data.npc.statBlock;
    steps.push(
      {
        key: 'profile',
        label: t.steps.profile,
        validate: nameProblem,
        render: () => (
          <div className="space-y-5">
            {header(t.steps.profile, t.npc.intro)}
            <TextField label={t.fields.name} value={data.name} onChange={(name) => update({ name })} required maxLength={200} />
            <TextField label={t.npc.role} value={data.npc.role} onChange={(role) => setNpc({ role })} hint={t.npc.roleHint} maxLength={200} />
            <TextField label={t.npc.appearance} value={data.npc.appearance} onChange={(appearance) => setNpc({ appearance })} rows={3} maxLength={4000} />
            <TextField label={t.npc.publicDescription} value={data.description} onChange={(description) => update({ description })} hint={t.fields.descriptionHint} rows={6} maxLength={20000} />
            <Toggle checked={data.npc.revealed} onChange={(revealed) => setNpc({ revealed })} label={t.npc.revealed} description={t.npc.revealedHint} />
          </div>
        ),
      },
      {
        key: 'gm',
        label: t.steps.gm,
        render: () => (
          <div className="space-y-5">
            {header(t.steps.gm)}
            <TextField label={t.npc.motives} value={data.npc.motives} onChange={(motives) => setNpc({ motives })} rows={3} maxLength={4000} />
            <TextField label={t.npc.secrets} value={data.npc.secrets} onChange={(secrets) => setNpc({ secrets })} rows={3} maxLength={4000} />
            <TextField label={t.npc.gmNotes} value={data.npc.gmNotes} onChange={(gmNotes) => setNpc({ gmNotes })} hint={t.fields.descriptionHint} rows={6} maxLength={20000} />
          </div>
        ),
      },
      {
        key: 'statBlock',
        label: t.steps.statBlock,
        children: statBlock ? statBlockSteps(statBlock, setStatBlock, 'statBlock-', false) : undefined,
        render: () => (
          <div className="space-y-5">
            {header(t.steps.statBlock, t.npc.statBlockIntro)}
            <div className="flex flex-wrap gap-3">
              {statBlock ? (
                <Button type="button" size="sm" variant="danger" icon="trash" onClick={() => update({ template: null, npc: { ...data.npc, statBlock: null } })}>
                  {t.npc.removeStatBlock}
                </Button>
              ) : (
                <Button type="button" size="sm" variant="secondary" icon="plus" onClick={() => setNpc({ statBlock: { ...blankCreature(lang), typeLine: '' } })}>
                  {t.npc.blankStatBlock}
                </Button>
              )}
            </div>
            <h3 className="text-sm font-semibold text-heading">{t.npc.fromTemplate}</h3>
            <TemplatePicker
              monsters={monsters}
              selected={data.template}
              locale={lang}
              dictionary={dictionary}
              onApply={(template) => setData((current) => ({ ...current, template: template.slug, npc: { ...current.npc, statBlock: creatureFromMonster(template.data, lang) } }))}
            />
          </div>
        ),
      },
    );
  }

  if (kind === 'spell') {
    steps.push(
      {
        key: 'basics',
        label: t.steps.basics,
        validate: (draft) => nameProblem(draft) ?? spellProblem(draft.spell, 'basics', dictionary),
        render: () => (
          <div className="space-y-5">
            {header(t.steps.basics)}
            {nameAndDescription()}
            {visibilityField()}
            <SpellBasicsFields form={data.spell} onChange={setSpell} dictionary={dictionary} classes={classes} locale={lang} />
          </div>
        ),
      },
      {
        key: 'mechanics',
        label: t.steps.mechanics,
        validate: (draft) => spellProblem(draft.spell, 'mechanics', dictionary),
        render: () => (
          <div className="space-y-5">
            {header(t.steps.mechanics)}
            <SpellMechanicsFields form={data.spell} onChange={setSpell} dictionary={dictionary} />
          </div>
        ),
      },
    );
  }

  if (kind === 'item') {
    steps.push({
      key: 'basics',
      label: t.steps.basics,
      validate: nameProblem,
      render: () => (
        <div className="space-y-5">
          {header(t.steps.basics)}
          {nameAndDescription()}
          {visibilityField()}
          <ItemBasicsFields form={data.item} onChange={setItem} dictionary={dictionary} />
        </div>
      ),
    });
    if (data.item.itemKind !== 'gear') {
      steps.push({
        key: 'properties',
        label: t.steps.properties,
        validate: (draft) => itemProblem(draft.item, dictionary),
        render: () => (
          <div className="space-y-5">
            {header(t.steps.properties)}
            <ItemPropertiesFields form={data.item} onChange={setItem} dictionary={dictionary} />
          </div>
        ),
      });
    }
  }

  // -------------------------------------------------------------------------
  // Saving
  // -------------------------------------------------------------------------

  /** Payloads to store, or the parser's problems */
  const buildPayloads = (lineageId: string, profileId: string): { main: EntryPayload; gm: EntryPayload | null } | { problems: string[] } => {
    let main: EntryPayload;
    let gm: EntryPayload | null = null;
    if (kind === 'npc') {
      main = entryPayload(lineageId, data.name, data.description, npcProfileData(data.npc, lang), lang);
      gm = entryPayload(lineageId, data.name, data.npc.gmNotes, npcGmData(data.npc, profileId, lang), lang);
    } else {
      const content = kind === 'creature' ? creatureToMonster(data.creature, lang) : kind === 'spell' ? spellToData(data.spell, lang) : itemToData(data.item, lang);
      main = entryPayload(lineageId, data.name, data.description, content, lang);
    }
    const problems = [main, ...(gm ? [gm] : [])].flatMap((payload) => {
      const result = parseContentPayload(kind, payload);
      return result.ok ? [] : result.problems;
    });
    return problems.length > 0 ? { problems } : { main, gm };
  };

  const submit = async () => {
    setSubmitting(true);
    setNotice(null);
    const current = stored.current;
    const lineageId = current?.lineageId ?? variantKey ?? uuidV7();
    const profileId = current?.main?.id ?? uuidV7();
    const payloads = buildPayloads(lineageId, profileId);
    if ('problems' in payloads) {
      setNotice({ tone: 'danger', message: formatMessage(t.invalid, { problems: payloads.problems.slice(0, 5).join('; ') }) });
      setSubmitting(false);
      return;
    }
    try {
      const visibility: CampaignContentVisibility = kind === 'npc' ? (data.npc.revealed ? 'party' : 'gm') : data.visibility;
      const previous = current?.main ?? null;
      const main = await saveWithRetry(() =>
        saveCampaignContent(
          { campaignId: props.campaignId, kind, visibility, payload: payloads.main, ...(previous ? { previous } : { id: profileId }) },
          keys,
          identity,
        ),
      );
      // A retry after a later failure updates the stored rows instead of creating new ones
      stored.current = { lineageId, main, gm: current?.gm ?? null };

      if (payloads.gm) {
        const previousGm = current?.gm ?? null;
        const gmPayload = payloads.gm;
        const gm = await saveWithRetry(() =>
          saveCampaignContent({ campaignId: props.campaignId, kind, visibility: 'gm', payload: gmPayload, ...(previousGm ? { previous: previousGm } : {}) }, keys, identity),
        );
        stored.current = { lineageId, main, gm };
      }

      if (variantKey) {
        await updateRulesetManifest(props.campaignId, keys, identity, library.ruleset, (manifest) =>
          restoreSrdEntries({ ...manifest, overrides: { ...manifest.overrides, [variantKey]: main.id } }, [variantKey]),
        );
      }
      clearEditTarget();
      setDone(true);
    } catch (err) {
      console.error('[content] Saving failed:', err);
      setNotice({ tone: 'danger', message: t.saveFailed });
      setSubmitting(false);
    }
  };

  // -------------------------------------------------------------------------
  // Preview
  // -------------------------------------------------------------------------

  const previewForm = kind === 'creature' ? data.creature : kind === 'npc' ? data.npc.statBlock : null;
  const aside = previewForm ? (
    data.name.trim() ? (
      <StatBlock name={{ [lang]: data.name.trim() }} data={creatureToMonster(previewForm, lang)} locale={lang} dictionary={dictionary} />
    ) : (
      <p className="text-xs text-fg-muted">{t.preview.empty}</p>
    )
  ) : undefined;

  const title = (isNew ? t.titles.new : t.titles.edit)[kind];
  const languageName = (t.languages as Partial<Record<string, string>>)[lang] ?? lang;

  return (
    <Wizard<ContentDraft>
      title={title}
      subtitle={formatMessage(t.subtitle, { language: languageName })}
      icon={KIND_ICONS[kind]}
      steps={steps}
      data={data}
      onUpdate={update}
      labels={dictionary.wizard}
      submitLabel={t.submit}
      submittingLabel={t.submitting}
      isSubmitting={submitting || done}
      onSubmit={() => void submit()}
      cancelHref={props.cancelHref}
      isDirty={!done && JSON.stringify(data) !== initialJson}
      notice={notice}
      aside={aside}
      navFooterNote={<p className="text-2xs text-fg-faint">{t.navNote}</p>}
    />
  );
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

function Loader({ props, identity }: { props: ContentWizardProps; identity: Identity }) {
  const dictionary = getTranslations(props.lang);
  const t = dictionary.contentWizard;
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useEffect(() => {
    let active = true;
    openSession(props, identity)
      .then((next) => active && setState(next))
      .catch((err) => {
        console.error('[content] Opening the wizard failed:', err);
        if (active) setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
    // The page props never change; the identity is fixed once unlocked
  }, [identity]);

  if (state.kind === 'loading') {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  if (state.kind !== 'ready') {
    const message = state.kind === 'missing' ? t.editMissing : state.kind === 'not-found' ? t.notFound : t.loadFailed;
    return (
      <div className="space-y-3">
        <Alert tone={state.kind === 'failed' ? 'danger' : 'info'}>{message}</Alert>
        <a href={props.cancelHref} className="inline-flex items-center gap-2 text-sm text-fg-muted hover:text-accent">
          <Icon name="arrow-left" />
          {dictionary.contentManager.heading}
        </a>
      </div>
    );
  }
  return <Editor props={props} identity={identity} session={state.session} dictionary={dictionary} />;
}

export default function ContentWizard(props: ContentWizardProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Loader props={props} identity={identity} />}
    </IdentityGate>
  );
}
