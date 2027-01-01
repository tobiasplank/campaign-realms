/**
 * ContentWizard (phases 10.4 and 10.5): creates and edits campaign content
 * of the kinds commoner, creature, spell, item, class, subclass, species,
 * background and feat. Everything is encrypted in the browser; the server
 * only sees kind, visibility, sizes and timestamps.
 *
 * - The wizard writes in one language: the user's language for new content,
 *   the language an entry was written in when editing it.
 * - Every kind except commoners can start from an SRD entry. As a variant the new
 *   entry takes the original's place in the campaign (lineage
 *   `srd:<kind>:<slug>` plus a manifest override).
 * - commoners are two rows of one lineage: the profile (party once revealed) and
 *   the DM part (always DM roles only) with motives, secrets, notes and an
 *   optional stat block.
 * - Nothing is saved before the last step; payloads are checked with the
 *   strict parser first.
 */
import { later } from '../../base/Later';
import { withSrdNames } from '../../base/withRules';
import { grantProblem } from '../../../lib/campaignContent/grantDrafts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { keepAiMark, type AiStage } from '../../../lib/campaignContent/aiMark';
import Alert from '../../base/Alert';
import BackLink from '../../base/BackLink';
import Button from '../../base/Button';
import ChoiceRows from '../../base/ChoiceRows';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import StatBlock from '../StatBlock';
import { formatChallengeRating } from '../statBlockLines';
import type { CommonerBuild, useCommonerBuild } from './commonerBuild';
import { CreatureAbilityFields, creatureProblem, CreatureSectionFields, CreatureTypeFields, CreatureVitalsFields } from './CreatureFields';
import { ItemBasicsFields, itemBaseOptions, itemProblem, ItemPropertiesFields, SpellBasicsFields, SpellMechanicsFields, spellProblem } from './SpellItemFields';
import {
  BackgroundFields,
  backgroundProblem,
  ClassCoreFields,
  classProblem,
  ClassProficiencyFields,
  ClassProgressionFields,
  ClassSpellcastingFields,
  FeatFields,
  counterChoices,
  FeatureListFields,
  LanguageFields,
  featureGrantProblem,
  featureProblem,
  SpeciesFields,
  speciesProblem,
  SubclassClassField,
  type ClassChoice,
  type FeatChoice,
} from './OptionFields';
import WearerFields from './WearerFields';
import { FieldPart, RowSurface } from './FormParts';
import '../../../styles/library.css';
import TemplatePicker, { fetchSrdTemplate, type SrdTemplate } from './TemplatePicker';
import { gearChoices, gearProblemText, StartingEquipmentFields, ToolProficiencyFields } from './GearFields';
import type { GiftChoices } from './GrantEditor';
import GrantEditor from './LateGrantEditor';
import { asVariant, blankDraft, draftData, isStashedDraftData, textOf, withData, type ContentDraft } from './draft';
import { clearEditTarget, dropStashedDraft, getEditTarget, readStashedDraft, setEditTarget, stashDraft, type StashedDraft } from './handoff';
import { offeredChoices, statBlockChoices } from './statBlockRefs';
import type { SrdName } from '../../../lib/srd/load';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/items';
import '../../../i18n/parts/library';
import type { TranslationDictionary } from '../../../i18n/en';
import { codeFile, CodeFileError } from '../../../lib/ui/codeFile';
import { formatMessage } from '../../../lib/ui/format';
import { reloadPage } from '../../../lib/ui/unsavedText';
import { whenIdle } from '../../../lib/ui/whenIdle';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { activeCoins, coinKey, defaultCurrencyBook, type CurrencyBook } from '../../../lib/campaign/currency';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import { coinName, currencyName } from '../../campaign/currency/labels';
import { loadConditionSettings } from '../../../lib/items/conditionStore';
import { activeStages } from '../../../lib/items/conditions';
import type { Identity } from '../../../lib/crypto/identity';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { localize, parseContentRef, type ContentKind } from '../../../lib/srd/content';
import type { ContentDataByKind, CommonerGmData, CommonerProfileData } from '../../../lib/srd/schema';
import type { CampaignContentVisibility } from '../../../types/database.types';
import { ContentRequestError, saveCampaignContent, type ContentHandle } from '../../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../../lib/campaignContent/kinds';
import { loadCampaignLibrary, saveWithRetry, updateRulesetManifest, type CampaignLibrary } from '../../../lib/campaignContent/library';
import { SOURCE_KINDS, SOURCE_TEXT_MAX, type EntryPayload } from '../../../lib/campaignContent/payload';
import { parseContentPayload } from '../../../lib/campaignContent/registry';
import { srdKey, withVariants, type SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import { contentDependencies, isCharacterOptionKind, setCharacterOption, unlockForCharacters } from '../../../lib/campaignContent/characterContent';
import type { CharacterOptionRule } from '../../../lib/campaignContent/payload';
import { emptyUnlockSelection, UnlockScopeFields, useUnlockTargets } from '../UnlockEditor';
import { gearProblem, type EquipmentOptionForm, type ToolsForm } from '../../../lib/campaignContent/optionDrafts';
import { reconcileUnlocks } from '../../../lib/campaignContent/unlocks';
import {
  blankCreature,
  creatureFromMonster,
  creatureToMonster,
  entryPayload,
  itemIsWorn,
  commonerFromData,
  commonerGmData,
  commonerProfileData,
  payloadLanguage,
  syncCreature,
  templateKindOf,
  WIZARD_KINDS,
  type CreatureForm,
  type StatBlockNames,
  type WizardKind,
} from '../../../lib/campaignContent/drafts';
import { startingUnlock, startsHidden, withChoices } from '../../../lib/campaignContent/newAddress';
import { CONTENT_NAME_MAX, contentNameTarget, contentTemplateTarget, storeHandoff, takeContentDetails, takeHandoff, takePageHandoff, type ContentDetails } from '../../../lib/ui/handoff';
import { parseContentData, problemFields } from '../../../lib/srd/schema';

export type WizardMode = { type: 'new'; template: string | null; variant: boolean } | { type: 'edit' };

const AffectedCharacters = later(() => import('./AffectedCharacters'));

/** Fields stay readable on wide screens */
const FIELDS_WIDTH = 'max-w-4xl space-y-6';

/** What a commoner fights with */
type CommonerValues = 'none' | 'statBlock' | 'classLevels';

interface ContentWizardProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Kind of new content; null on the edit page (the stored row decides) */
  kind: WizardKind | null;
  mode: WizardMode;
  /** SRD index: templates, spell lists, classes of subclasses, origin feats, items for stat blocks */
  srd: SrdIndexEntry[];
  /** SRD languages for stat blocks (phase F7) */
  srdLanguages: SrdName[];
  cancelHref: string;
  /** New content: name to start with (text items, gear of stat blocks). Set by the
   * wizard itself from the tab's handoff, never from the URL (WP-03) */
  prefillName?: string;
  /** New content: description to start with, and whether only DM roles see it at first (from a text item, plan 06) */
  prefill?: ContentDetails;
  /** New content: page to return to after saving; gets `created=<content id>` */
  returnHref?: string;
}

/** Stored rows of the content being edited */
interface Stored {
  lineageId: string;
  /** The entry, or the profile of a commoner */
  main: ContentHandle | null;
  /** The DM part of a commoner */
  gm: ContentHandle | null;
  /** The assistant's mark of the stored entry, kept on edits (plan MCP server) */
  ai?: AiStage;
}

/** Everything but commoners: no class levels */
const useNoBuild = (): CommonerBuild | null => null;

interface Session {
  /** Commoners only: their class levels, loaded with the rules of the character wizard */
  useBuild?: typeof useCommonerBuild;
  kind: WizardKind;
  lang: string;
  keys: CampaignKeys;
  library: CampaignLibrary;
  stored: Stored | null;
  initial: ContentDraft;
  /** Step to open after returning from another wizard (phase F7) */
  resumeStep?: string;
  /** The campaign plays with item conditions (house rule): spells may carry a repair power */
  itemConditions: boolean;
  /** The campaign's currencies, for gifts of feats and species (plan M6) */
  currencyBook: CurrencyBook;
}

/** Draft from an SRD template: name, description and the kind's form */
function withTemplate(draft: ContentDraft, kind: WizardKind, template: SrdTemplate, lang: string, srd: readonly SrdIndexEntry[], names: StatBlockNames): ContentDraft {
  const category = srd.find((entry) => entry.kind === template.kind && entry.slug === template.slug)?.facts.category;
  return {
    ...withData(draft, kind, template.data, lang, category, names),
    template: template.slug,
    name: textOf(template.name, lang),
    description: textOf(template.description, lang),
  };
}

const hasVariant = (library: CampaignLibrary, kind: ContentKind, slug: string | null): boolean =>
  slug !== null && Object.hasOwn(library.ruleset.manifest.overrides, srdKey(kind, slug));

type LoadState = { kind: 'loading' } | { kind: 'failed'; reload: boolean } | { kind: 'missing' } | { kind: 'not-found' } | { kind: 'ready'; session: Session };

/**
 * Opens the campaign and, when editing, the content named by the content
 * area. Back from creating a referenced entry (`resume=1`), the stashed
 * draft replaces the stored state and gets the new entry (`created`).
 */
async function openSession(props: ContentWizardProps, identity: Identity): Promise<LoadState> {
  const params = new URLSearchParams(window.location.search);
  const stash = params.get('resume') === '1' ? readStashedDraft(props.campaignId, (value): value is ContentDraft => isStashedDraftData(value, props.lang)) : null;
  if (stash?.contentId) setEditTarget({ campaignId: props.campaignId, contentId: stash.contentId });
  const state = await openStored(props, identity);
  if (state.kind === 'ready' && state.session.kind === 'commoner') state.session.useBuild = (await codeFile(() => import('./commonerBuild'))).useCommonerBuild;
  // Only what opens uses up the draft and its marks: after a failure both are there for the next try
  if (state.kind !== 'ready') return state;
  if (stash) dropStashedDraft();
  if (params.has('resume') || params.has('created')) {
    const clean = new URL(window.location.href);
    clean.searchParams.delete('resume');
    clean.searchParams.delete('created');
    window.history.replaceState(null, '', clean.pathname + clean.search);
  }
  if (!stash) return state;
  const { session } = state;
  const names = statBlockChoices(props.srd, props.srdLanguages, { entries: session.library.entries, excluded: new Set() }, session.lang).names;
  const created = session.library.entries.find((entry) => entry.id === params.get('created') && entry.kind === 'item');
  const ref = created ? `campaign:${created.handle.id}@${created.handle.revision}` : null;
  return { kind: 'ready', session: { ...session, initial: withCreatedGear(stash, ref, names, session.lang), resumeStep: stash.step } };
}

/** The stashed draft with the created item in the gear it was created for */
function withCreatedGear(stash: StashedDraft<ContentDraft>, ref: string | null, names: StatBlockNames, lang: string): ContentDraft {
  const draft = stash.data;
  const add = (form: CreatureForm): CreatureForm => (!ref || form.gear.includes(ref) ? form : syncCreature({ ...form, gear: [...form.gear, ref] }, lang, names));
  if (stash.field === 'creature.gear') return { ...draft, creature: add(draft.creature) };
  return draft.commoner.statBlock ? { ...draft, commoner: { ...draft.commoner, statBlock: add(draft.commoner.statBlock) } } : draft;
}

async function openStored(props: ContentWizardProps, identity: Identity): Promise<LoadState> {
  const keys = await ensureCampaignKeys(props.campaignId, identity);
  const [library, itemConditions, currencyBook] = await Promise.all([
    loadCampaignLibrary(props.campaignId, keys, identity, { toRead: props.mode.type !== 'new' }),
    loadConditionSettings(props.campaignId, keys, identity)
      .then((loaded) => activeStages(loaded.settings).length > 0)
      .catch(() => false),
    loadCurrencyBook(props.campaignId, keys, identity)
      .then((loaded) => loaded.book)
      .catch(() => defaultCurrencyBook()),
  ]);
  const namesIn = (lang: string) => statBlockChoices(props.srd, props.srdLanguages, { entries: library.entries, excluded: new Set() }, lang).names;

  if (props.mode.type === 'new') {
    const kind = props.kind ?? 'creature';
    const templateKind = templateKindOf(kind);
    let initial = blankDraft(kind, props.lang);
    if (props.prefillName) initial = { ...initial, name: props.prefillName };
    if (templateKind && props.mode.template) {
      try {
        const template = await fetchSrdTemplate(templateKind, props.mode.template);
        // A second variant of the same SRD entry would push the first one out of the manifest
        initial = asVariant(withTemplate(initial, kind, template, props.lang, props.srd, namesIn(props.lang)), props.mode.variant && !hasVariant(library, templateKind, props.mode.template));
        // Made from a text item: the template gives the values, name and description stay the text item's
        if (props.prefill && props.prefillName) initial = { ...initial, name: props.prefillName };
      } catch (err) {
        // The template step stays open to pick another one
        console.error('[content] Loading the template failed:', err);
      }
    }
    if (props.prefill?.description) initial = { ...initial, description: props.prefill.description };
    if (props.prefill?.secret || startsHidden(window.location.search)) initial = { ...initial, visibility: 'gm' };
    return { kind: 'ready', session: { kind, lang: props.lang, keys, library, itemConditions, currencyBook, stored: null, initial } };
  }

  const id = getEditTarget(props.campaignId);
  if (!id) return { kind: 'missing' };
  const row = library.entries.find((entry) => entry.id === id);
  if (!row || !(WIZARD_KINDS as readonly string[]).includes(row.kind)) return { kind: 'not-found' };
  const kind = row.kind as WizardKind;

  if (kind === 'commoner') {
    const profile = row.payload.data.part === 'gm' ? library.entries.find((entry) => entry.id === row.payload.data.profile) : row;
    if (!profile) return { kind: 'not-found' };
    const gm = library.entries.find((entry) => entry.kind === 'commoner' && entry.payload.data.part === 'gm' && entry.payload.data.profile === profile.id);
    const lang = payloadLanguage(profile.payload, props.lang);
    const commoner = commonerFromData(
      profile.payload.data as unknown as CommonerProfileData,
      gm ? (gm.payload.data as unknown as CommonerGmData) : null,
      gm ? gm.payload.description : null,
      lang,
      namesIn(lang),
    );
    const initial: ContentDraft = {
      ...blankDraft(kind, lang),
      name: textOf(profile.payload.name, lang),
      description: textOf(profile.payload.description, lang),
      commoner: { ...commoner, revealed: profile.visibility === 'party' },
    };
    return {
      kind: 'ready',
      session: { kind, lang, keys, library, itemConditions, currencyBook, stored: { lineageId: profile.payload.lineageId, main: profile.handle, gm: gm?.handle ?? null }, initial },
    };
  }

  const lang = payloadLanguage(row.payload, props.lang);
  const initial: ContentDraft = {
    ...withData(blankDraft(kind, lang), kind, row.payload.data, lang, undefined, namesIn(lang)),
    name: textOf(row.payload.name, lang),
    description: textOf(row.payload.description, lang),
    visibility: row.visibility,
    source: row.payload.source ?? { kind: 'none', text: '' },
  };
  return { kind: 'ready', session: { kind, lang, keys, library, itemConditions, currencyBook, stored: { lineageId: row.payload.lineageId, main: row.handle, gm: null, ...(row.payload.ai ? { ai: row.payload.ai } : {}) }, initial } };
}

// ---------------------------------------------------------------------------
// Data of other entries (classes of subclasses, origin feats of backgrounds)
// ---------------------------------------------------------------------------

/** Campaign reference of a stored row, as data of other entries names it */
const campaignRef = (handle: ContentHandle): string => `campaign:${handle.id}@${handle.revision}`;

/** Data of an SRD entry or campaign entry, loaded on demand; variants replace their SRD original */
function useEntryData<K extends 'class' | 'feat'>(library: CampaignLibrary, kind: K, value: string | null): ContentDataByKind[K] | null | undefined {
  const [loaded, setLoaded] = useState<Record<string, ContentDataByKind[K] | null>>({});
  const local = useMemo(() => {
    if (!value) return null;
    const ref = parseContentRef(value);
    const id = ref?.source === 'campaign' ? ref.contentId : library.ruleset.manifest.overrides[srdKey(kind, value)];
    const row = id ? library.entries.find((entry) => entry.id === id) : undefined;
    return row ? parseContentData(kind, row.payload.data) : null;
  }, [library, kind, value]);

  useEffect(() => {
    if (!value || local || parseContentRef(value) || Object.hasOwn(loaded, value)) return;
    let active = true;
    fetchSrdTemplate(kind, value)
      .then((entry) => active && setLoaded((current) => ({ ...current, [value]: parseContentData(kind, entry.data) })))
      .catch((err) => {
        console.error('[content] Loading an SRD entry failed:', err);
        if (active) setLoaded((current) => ({ ...current, [value]: null }));
      });
    return () => {
      active = false;
    };
  }, [kind, value, local, loaded]);

  if (!value) return null;
  if (local) return local;
  return Object.hasOwn(loaded, value) ? loaded[value] : undefined;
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
  /** Combat values of a commoner that gave way to another choice */
  const dropped = useRef<{ statBlock?: CreatureForm; template?: string | null; build?: ContentDraft['commoner']['build'] }>({});
  const initialJson = useMemo(() => JSON.stringify(session.initial), [session.initial]);
  const isNew = props.mode.type === 'new';
  const templateKind = templateKindOf(kind);
  // What the entry already names stays among its choices, also after the campaign disabled it
  const { entries: offered, excluded } = useMemo(() => offeredChoices(library, initialJson), [library, initialJson]);

  const srdOf = (of: ContentKind) => props.srd.filter((entry) => entry.kind === of);
  const monsters = useMemo(() => props.srd.filter((entry) => entry.kind === 'monster'), [props.srd]);
  const srdClasses = useMemo(() => props.srd.filter((entry) => entry.kind === 'class'), [props.srd]);

  useEffect(() => {
    if (!done) return;
    const created = stored.current?.main?.id;
    if (props.returnHref && created) {
      const target = new URL(props.returnHref, window.location.origin);
      target.searchParams.set('created', created);
      window.location.assign(target.pathname + target.search);
      return;
    }
    window.location.assign(props.cancelHref);
  }, [done, props.cancelHref, props.returnHref]);

  const update = (patch: Partial<ContentDraft>) => {
    setNotice(null);
    setData((current) => ({ ...current, ...patch }));
  };
  /** Changes one kind's form */
  const setForm =
    <K extends 'creature' | 'commoner' | 'spell' | 'item' | 'class' | 'subclass' | 'species' | 'background' | 'feat' | 'language'>(key: K) =>
    (patch: Partial<ContentDraft[K]>) => {
      setNotice(null);
      setData((current) => ({ ...current, [key]: { ...current[key], ...patch } }));
    };
  const setCreature = setForm('creature');
  const setCommoner = setForm('commoner');
  const [useBuild] = useState<typeof useCommonerBuild | typeof useNoBuild>(() => session.useBuild ?? useNoBuild);
  const commonerBuild = useBuild({ data, setBuild: (build) => setCommoner({ build }), library, lang, dictionary });
  const [requestedStep] = useState<{ key: string; nonce: number } | null>(() =>
    session.resumeStep ? { key: session.resumeStep, nonce: Date.now() } : null,
  );
  const refs = useMemo(() => statBlockChoices(props.srd, props.srdLanguages, { entries: offered, excluded }, lang), [props.srd, props.srdLanguages, offered, excluded, lang]);
  /** Leaving for another wizard; unsaved changes are stashed, so no warning */
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  useEffect(() => {
    if (leaveTo) window.location.assign(leaveTo);
  }, [leaveTo]);
  /** Creates an item for a stat block's gear in the item wizard, then returns here with the draft */
  const createItem = (field: StashedDraft<ContentDraft>['field'], step: string) => (name: string) => {
    const contentId = props.mode.type === 'edit' ? (stored.current?.main?.id ?? null) : null;
    if (!stashDraft({ campaignId: props.campaignId, contentId, data, step, field })) {
      setNotice({ tone: 'danger', message: t.saveFailed });
      return;
    }
    const back = new URL(window.location.href);
    back.searchParams.set('resume', '1');
    back.searchParams.delete('created');
    const target = new URL(window.location.pathname.replace(/\/(new|edit)$/, '/new'), window.location.origin);
    target.searchParams.set('kind', 'item');
    storeHandoff(contentNameTarget(props.campaignId, 'item'), name, CONTENT_NAME_MAX);
    target.searchParams.set('return', back.pathname + back.search);
    setLeaveTo(target.pathname + target.search);
  };
  const setStatBlock = (patch: Partial<CreatureForm>) =>
    setData((current) => (current.commoner.statBlock ? { ...current, commoner: { ...current.commoner, statBlock: { ...current.commoner.statBlock, ...patch } } } : current));

  const variantKey = isNew && templateKind && data.variant && data.template ? srdKey(templateKind, data.template) : null;

  // Character options are offered in character creation only once unlocked; new
  // entries are unlocked for all characters right away unless the DM says no.
  // Variants take their original's place and are never unlocked on their own.
  const storedId = session.stored?.main?.id ?? null;
  const unlockRule = storedId ? library.ruleset.manifest.characterOptions[storedId] : undefined;
  const isVariant = isNew ? variantKey !== null : parseContentRef(session.stored?.lineageId)?.source === 'srd';
  const unlockable = isCharacterOptionKind(kind) && !isVariant;
  const [rule, setRule] = useState<CharacterOptionRule | null>(() => unlockRule ?? (isNew ? startingUnlock(window.location.search, kind === 'item' || props.prefill?.secret ? null : { scope: 'all' }) : null));
  const targets = useUnlockTargets(props.campaignId, keys, identity, lang, dictionary.characters.card.unnamed);
  const unlockForAll = unlockable && rule?.scope === 'all';

  // Loading the page again never opens the entry for more people, also on older steps of the tab's history
  const hidden = data.visibility === 'gm';
  useEffect(() => {
    if (!isNew) return;
    const remember = () => {
      const { pathname, search, hash, href } = window.location;
      const next = withChoices(href, hidden, unlockable ? rule : undefined);
      if (next !== pathname + search + hash) window.history.replaceState(window.history.state, '', next);
    };
    remember();
    window.addEventListener('popstate', remember);
    return () => window.removeEventListener('popstate', remember);
  }, [isNew, hidden, unlockable, rule]);

  // A later step of these kinds edits effects: their editor is there before the step opens
  const withEffects = isCharacterOptionKind(kind) && kind !== 'spell' && kind !== 'item' && kind !== 'language';
  useEffect(() => (withEffects ? whenIdle(() => GrantEditor.preload()) : undefined), [withEffects]);

  const required = (field: string) => formatMessage(t.required, { field });
  const nameProblem = (draft: ContentDraft) => (draft.name.trim() ? null : required(t.fields.name));
  const name = (entry: { name: Parameters<typeof localize>[0] }) => localize(entry.name, lang);

  // -------------------------------------------------------------------------
  // Choices that come from other entries
  // -------------------------------------------------------------------------

  // Spells a magic item can cast: SRD spells of the campaign and own spells
  const spellOptions = useMemo(
    () => [
      ...srdOf('spell').filter((entry) => !excluded.has(srdKey('spell', entry.slug))).map((entry) => ({ value: entry.slug, label: name(entry) })),
      ...offered.filter((entry) => entry.kind === 'spell' && !parseContentRef(entry.payload.lineageId)).map((entry) => ({ value: campaignRef(entry.handle), label: name(entry.payload) })),
    ].sort((a, b) => a.label.localeCompare(b.label, lang)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labels only depend on the language; srdOf follows props.srd
    [props.srd, offered, excluded, lang],
  );

  // SRD weapons and armor a magic item can be built on
  const itemBases = useMemo(() => itemBaseOptions(props.srd, lang, (slug) => excluded.has(srdKey('item', slug))), [props.srd, lang, excluded]);

  const classChoices: ClassChoice[] = useMemo(
    () => [
      ...srdClasses.filter((entry) => !excluded.has(srdKey('class', entry.slug))).map((entry) => ({ value: entry.slug, label: name(entry) })),
      ...offered
        .filter((entry) => entry.kind === 'class' && !parseContentRef(entry.payload.lineageId))
        .map((entry) => ({ value: campaignRef(entry.handle), label: name(entry.payload) })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labels only depend on the language
    [srdClasses, offered, excluded, lang],
  );
  const subclassClass = useEntryData(library, 'class', kind === 'subclass' ? data.subclass.classRef || null : null);
  const subclassLevels = subclassClass ? subclassClass.subclassFeatureLevels : null;

  // Every feat of the campaign; fixed background feats are origin feats, a feat choice may list any
  const allFeats: (FeatChoice & { origin: boolean })[] = useMemo(
    () => [
      ...srdOf('feat')
        .filter((entry) => !excluded.has(srdKey('feat', entry.slug)))
        .map((entry) => ({ value: entry.slug, label: name(entry), variants: null, origin: entry.facts.category === 'origin' })),
      ...offered
        .filter((entry) => entry.kind === 'feat' && !parseContentRef(entry.payload.lineageId))
        .map((entry) => ({ value: campaignRef(entry.handle), label: name(entry.payload), variants: null, origin: parseContentData('feat', entry.payload.data)?.category === 'origin' })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labels only depend on the language; srdOf follows props.srd
    [props.srd, offered, excluded, lang],
  );
  const featChoices = useMemo(() => allFeats.filter((feat) => feat.origin), [allFeats]);
  const backgroundFeat = useEntryData(library, 'feat', kind === 'background' ? data.background.feat || null : null);
  const featsWithVariants: FeatChoice[] = featChoices.map((choice) =>
    choice.value === data.background.feat && backgroundFeat?.variants
      ? { ...choice, variants: backgroundFeat.variants.map((variant) => ({ key: variant.key, label: localize(variant.name, lang) })) }
      : choice,
  );

  // -------------------------------------------------------------------------
  // Shared fields
  // -------------------------------------------------------------------------

  const sourceFields = () => (
    <FieldPart title={t.source.label}>
      <SegmentedControl<ContentDraft['source']['kind']>
        label={t.source.label}
        value={data.source.kind}
        onChange={(origin) => update({ source: { ...data.source, kind: origin } })}
        options={(['none', ...SOURCE_KINDS] as const).map((value) => ({ value, label: t.source.kinds[value] }))}
      />
      {data.source.kind !== 'none' && (
        <TextField label={t.source.text} hint={data.source.kind === 'book' ? t.source.bookHint : t.source.ownHint} value={data.source.text} maxLength={SOURCE_TEXT_MAX} onChange={(text) => update({ source: { ...data.source, text } })} />
      )}
    </FieldPart>
  );

  const nameAndDescription = (descriptionLabel = t.fields.description) => (
    <>
      <TextField label={t.fields.name} value={data.name} onChange={(value) => update({ name: value })} required maxLength={200} />
      <TextField label={descriptionLabel} value={data.description} onChange={(description) => update({ description })} hint={t.fields.descriptionHint} rows={6} maxLength={20000} />
    </>
  );

  const visibilityField = () => {
    const options: CampaignContentVisibility[] = session.initial.visibility === 'selected' ? ['party', 'gm', 'selected'] : ['party', 'gm'];
    return (
      <div className="space-y-4">
        {unlockable && (
          <div className="space-y-2">
            <UnlockScopeFields value={rule} onChange={setRule} targets={targets} locale={lang} labels={dictionary.contentManager.unlockScope} />
            <p className="text-2xs text-fg-muted">{rule ? t.fields.unlockVisibility : t.fields.unlockOff}</p>
          </div>
        )}
        {!(unlockable && rule) && (
          <ChoiceRows<CampaignContentVisibility>
            label={t.fields.visibility}
            value={data.visibility}
            onChange={(visibility) => update({ visibility })}
            options={options.map((value) => ({ value, label: dictionary.contentManager.visibility[value], detail: t.fields.visibilityHints[value] }))}
          />
        )}
      </div>
    );
  };

  const header = (title: string, description?: string) => <WizardStepHeader title={title} description={description} />;

  /** Basics step: name, description, visibility and the kind's own fields */
  const basicsStep = (fields: React.ReactNode, validate?: (draft: ContentDraft) => string | null): WizardStep<ContentDraft> => ({
    key: 'basics',
    label: t.steps.basics,
    validate: (draft) => nameProblem(draft) ?? (unlockable && emptyUnlockSelection(rule) ? t.fields.unlockEmpty : null) ?? validate?.(draft) ?? null,
    render: () => (
      <div className="space-y-5">
        {header(t.steps.basics)}
        <div className={FIELDS_WIDTH}>
          {nameAndDescription()}
          {visibilityField()}
          {sourceFields()}
          {fields}
        </div>
      </div>
    ),
  });

  /** `wide`: a list with its open entry beside it takes the whole width */
  const step = (key: string, label: string, body: React.ReactNode, validate?: (draft: ContentDraft) => string | null, description?: string, wide = false): WizardStep<ContentDraft> => ({
    key,
    label,
    ...(validate ? { validate } : {}),
    render: () => (
      <div className="space-y-5">
        {header(label, description)}
        <div className={wide ? 'space-y-5' : FIELDS_WIDTH}>{body}</div>
      </div>
    ),
  });

  // -------------------------------------------------------------------------
  // Template step (every kind except commoners, new content only)
  // -------------------------------------------------------------------------

  const factsOf = (entry: SrdIndexEntry): string => {
    if (entry.facts.challengeRating !== undefined) return formatMessage(dictionary.contentManager.challengeRating, { cr: formatChallengeRating(entry.facts.challengeRating) });
    if (entry.facts.level !== undefined) return entry.facts.level === 0 ? dictionary.rules.cantrip : formatMessage(dictionary.rules.spellLevel, { level: entry.facts.level });
    if (entry.kind === 'feat' && entry.facts.category) return t.feat.categories[entry.facts.category as keyof typeof t.feat.categories] ?? '';
    return '';
  };

  const templateStep = (): WizardStep<ContentDraft> | null => {
    if (!isNew || !templateKind) return null;
    const creature = kind === 'creature';
    const exists = hasVariant(library, templateKind, data.template);
    return step(
      'template',
      t.steps.template,
      <>
        <TemplatePicker
          blank={{
            label: creature ? t.template.blank : t.template.blankEntry,
            onPick: () => setData((current) => ({ ...blankDraft(kind, lang), visibility: current.visibility, name: props.prefillName ?? '' })),
          }}
          entries={srdOf(templateKind)}
          selected={data.template}
          locale={lang}
          dictionary={dictionary}
          facts={factsOf}
          onApply={(template) =>
            setData((current) => asVariant(withTemplate(current, kind, template, lang, props.srd, refs.names), current.variant && !hasVariant(library, templateKind, template.slug)))
          }
        />
        {data.template && (
          <div className="realm-surface space-y-2 p-4">
            <Toggle
              checked={data.variant}
              onChange={(variant) => setData((current) => asVariant(current, variant))}
              label={t.template.variant}
              description={creature ? t.template.variantHint : t.template.variantHintEntry}
              disabled={exists}
            />
            {exists && <p className="text-2xs text-warning">{creature ? t.template.variantExists : t.template.variantExistsEntry}</p>}
          </div>
        )}
      </>,
      undefined,
      creature ? t.template.intro : t.template.introEntry,
    );
  };

  // -------------------------------------------------------------------------
  // Stat block steps (creatures and commoner stat blocks)
  // -------------------------------------------------------------------------

  const statBlockSteps = (form: CreatureForm, onChange: (patch: Partial<CreatureForm>) => void, prefix: string, withEntryFields: boolean): WizardStep<ContentDraft>[] => {
    const fields = { form, onChange, lang, dictionary, refs, onCreateItem: createItem(prefix ? 'commoner.gear' : 'creature.gear', `${prefix}abilities`) };
    const pick = (draft: ContentDraft) => (prefix ? draft.commoner.statBlock : draft.creature);
    const check = (part: 'type' | 'vitals' | 'sections') => (draft: ContentDraft) => {
      const current = pick(draft);
      return current ? creatureProblem(current, part, dictionary) : null;
    };
    return [
      {
        key: `${prefix}basics`,
        label: t.steps.basics,
        validate: (draft) => (withEntryFields ? nameProblem(draft) : null) ?? check('type')(draft),
        render: () => (
          <div className="space-y-5">
            {header(t.steps.basics)}
            <div className={FIELDS_WIDTH}>
            {withEntryFields && (
              <>
                {nameAndDescription()}
                {visibilityField()}
                {sourceFields()}
              </>
            )}
            <CreatureTypeFields {...fields} />
            </div>
          </div>
        ),
      },
      step(`${prefix}statistics`, t.steps.statistics, <CreatureVitalsFields {...fields} />, check('vitals')),
      step(`${prefix}abilities`, t.steps.abilities, <CreatureAbilityFields {...fields} />),
      step(`${prefix}actions`, t.steps.actions, <CreatureSectionFields {...fields} />, check('sections')),
    ];
  };

  const gear = useMemo(() => gearChoices(props.srd, library, refs), [props.srd, library, refs]);
  const currencies = dictionary.currencies;
  const gifts = useMemo<GiftChoices>(
    () => ({
      ...gear,
      coins: session.currencyBook.currencies.flatMap((currency) =>
        activeCoins(currency).map((coin) => ({
          key: coinKey(currency.id, coin.id),
          label:
            session.currencyBook.currencies.length > 1
              ? formatMessage(dictionary.contentWizard.grants.giftCoin, { coin: coinName(currency, coin, currencies), currency: currencyName(currency, currencies) })
              : coinName(currency, coin, currencies),
        })),
      ),
    }),
    [gear, session.currencyBook, currencies, dictionary],
  );

  const equipmentFields = (form: { tools: ToolsForm; equipment: EquipmentOptionForm[] }, onChange: (patch: { tools?: ToolsForm; equipment?: EquipmentOptionForm[] }) => void, withTools: boolean) => (
    <div className="space-y-6">
      {withTools && <ToolProficiencyFields tools={form.tools} onChange={(tools) => onChange({ tools })} choices={gear} dictionary={dictionary} />}
      <StartingEquipmentFields equipment={form.equipment} onChange={(equipment) => onChange({ equipment })} tools={form.tools} choices={gear} dictionary={dictionary} />
    </div>
  );
  const equipmentProblem = (form: { tools: ToolsForm; equipment: EquipmentOptionForm[] }) => {
    const problem = gearProblem(form.tools, form.equipment);
    return problem ? gearProblemText(problem, dictionary) : null;
  };

  // -------------------------------------------------------------------------
  // Steps per kind
  // -------------------------------------------------------------------------

  const steps: WizardStep<ContentDraft>[] = [];
  const template = templateStep();
  if (template) steps.push(template);

  if (kind === 'creature') steps.push(...statBlockSteps(data.creature, setCreature, '', true));

  if (kind === 'commoner') {
    const statBlock = data.commoner.statBlock;
    const values: CommonerValues = data.commoner.build ? 'classLevels' : statBlock ? 'statBlock' : 'none';
    // What was entered for another choice waits until the wizard ends, so trying one out loses nothing
    const chooseValues = (next: CommonerValues) => {
      dropped.current = { ...dropped.current, ...(statBlock ? { statBlock, template: data.template } : {}), ...(data.commoner.build ? { build: data.commoner.build } : {}) };
      const before = dropped.current;
      update({
        template: next === 'statBlock' ? (before.template ?? null) : null,
        commoner: {
          ...data.commoner,
          statBlock: next === 'statBlock' ? (before.statBlock ?? syncCreature(blankCreature(lang), lang, refs.names)) : null,
          build: next === 'classLevels' ? (before.build ?? commonerBuild?.empty() ?? null) : null,
        },
      });
    };
    steps.push(
      {
        key: 'profile',
        label: t.steps.profile,
        validate: nameProblem,
        render: () => (
          <div className="space-y-5">
            {header(t.steps.profile, t.commoner.intro)}
            <div className={FIELDS_WIDTH}>
            <TextField label={t.fields.name} value={data.name} onChange={(value) => update({ name: value })} required maxLength={200} />
            <TextField label={t.commoner.role} value={data.commoner.role} onChange={(role) => setCommoner({ role })} hint={t.commoner.roleHint} maxLength={200} />
            <TextField label={t.commoner.appearance} value={data.commoner.appearance} onChange={(appearance) => setCommoner({ appearance })} rows={3} maxLength={4000} />
            <TextField label={t.commoner.publicDescription} value={data.description} onChange={(description) => update({ description })} hint={t.fields.descriptionHint} rows={6} maxLength={20000} />
            <RowSurface>
              <Toggle checked={data.commoner.revealed} onChange={(revealed) => setCommoner({ revealed })} label={t.commoner.revealed} description={t.commoner.revealedHint} />
            </RowSurface>
            </div>
          </div>
        ),
      },
      step(
        'gm',
        t.steps.gm,
        <>
          <TextField label={t.commoner.motives} value={data.commoner.motives} onChange={(motives) => setCommoner({ motives })} rows={3} maxLength={4000} />
          <TextField label={t.commoner.secrets} value={data.commoner.secrets} onChange={(secrets) => setCommoner({ secrets })} rows={3} maxLength={4000} />
          <TextField label={t.commoner.gmNotes} value={data.commoner.gmNotes} onChange={(gmNotes) => setCommoner({ gmNotes })} hint={t.fields.descriptionHint} rows={6} maxLength={20000} />
        </>,
      ),
      {
        ...step(
          'statBlock',
          t.steps.combat,
          <>
            <ChoiceRows<CommonerValues>
              label={t.steps.combat}
              hideLabel
              value={values}
              onChange={chooseValues}
              options={(['none', 'statBlock', 'classLevels'] as const).map((value) => ({ value, label: t.commoner.values[value], detail: t.commoner.valuesHints[value] }))}
            />
            {commonerBuild?.status}
            {statBlock && (
            <FieldPart title={t.commoner.fromTemplate}>
            <TemplatePicker
              blank={{ label: t.template.blank, onPick: () => update({ template: null, commoner: { ...data.commoner, statBlock: syncCreature(blankCreature(lang), lang, refs.names) } }) }}
              entries={monsters}
              selected={data.template}
              locale={lang}
              dictionary={dictionary}
              facts={factsOf}
              onApply={(picked) => {
                const monster = parseContentData('monster', picked.data);
                if (monster) setData((current) => ({ ...current, template: picked.slug, commoner: { ...current.commoner, statBlock: creatureFromMonster(monster, lang, refs.names) } }));
              }}
            />
            </FieldPart>
            )}
          </>,
          undefined,
          t.commoner.statBlockIntro,
        ),
        children: statBlock ? statBlockSteps(statBlock, setStatBlock, 'statBlock-', false) : data.commoner.build ? commonerBuild?.steps : undefined,
      },
    );
  }

  if (kind === 'spell') {
    const setSpell = setForm('spell');
    steps.push(
      basicsStep(
        <SpellBasicsFields form={data.spell} onChange={setSpell} dictionary={dictionary} classes={classChoices} />,
        (draft) => spellProblem(draft.spell, 'basics', dictionary),
      ),
      step('mechanics', t.steps.mechanics, <SpellMechanicsFields form={data.spell} text={data.description} onChange={setSpell} dictionary={dictionary} itemConditions={session.itemConditions} />, (draft) =>
        spellProblem(draft.spell, 'mechanics', dictionary),
      ),
    );
  }

  if (kind === 'item') {
    const setItem = setForm('item');
    steps.push(
      basicsStep(
        <>
          <ItemBasicsFields form={data.item} onChange={setItem} dictionary={dictionary} spells={spellOptions} bases={itemBases} lang={lang} />
          {itemIsWorn(data.item) && (
            <WearerFields
              value={data.item.wearers}
              onChange={(wearers) => setItem({ wearers })}
              srd={props.srd}
              own={offered}
              excluded={excluded}
              characters={targets?.characters ?? null}
              campaignId={props.campaignId}
              keys={keys}
              identity={identity}
              dictionary={dictionary}
              lang={lang}
            />
          )}
        </>,
      ),
    );
    if (data.item.itemKind !== 'gear') {
      steps.push(step('properties', t.steps.properties, <ItemPropertiesFields form={data.item} onChange={setItem} dictionary={dictionary} />, (draft) => itemProblem(draft.item, dictionary)));
    }
  }

  if (kind === 'class') {
    const setClass = setForm('class');
    const fields = { form: data.class, onChange: setClass, dictionary };
    steps.push(
      basicsStep(<ClassCoreFields {...fields} />, (draft) => classProblem(draft.class, 'core', dictionary)),
      step('proficiencies', t.steps.proficiencies, <ClassProficiencyFields {...fields} gear={gear} />, (draft) => classProblem(draft.class, 'proficiencies', dictionary)),
      step('equipment', t.steps.equipment, equipmentFields(data.class, setClass, false), (draft) => equipmentProblem(draft.class)),
      step('spellcasting', t.steps.spellcasting, <ClassSpellcastingFields {...fields} />, (draft) => classProblem(draft.class, 'spellcasting', dictionary)),
      step(
        'features',
        t.steps.progression,
        <>
          <div className="max-w-4xl">
            <ClassProgressionFields {...fields} />
          </div>
          <FeatureListFields features={data.class.features} onChange={(features) => setClass({ features })} levelMode={{ type: 'multi' }} grantLang={lang} counters={counterChoices(data.class.kept.counters, lang)} dictionary={dictionary} />
        </>,
        (draft) => classProblem(draft.class, 'progression', dictionary) ?? featureProblem(draft.class.features, dictionary) ?? featureGrantProblem(draft.class.features, lang, dictionary),
        undefined,
        true,
      ),
    );
  }

  if (kind === 'subclass') {
    const setSubclass = setForm('subclass');
    steps.push(
      basicsStep(
        <SubclassClassField form={data.subclass} onChange={setSubclass} dictionary={dictionary} classes={classChoices} classLevels={subclassLevels} />,
        (draft) => (draft.subclass.classRef ? null : t.subclass.classRequired),
      ),
      step(
        'features',
        t.steps.features,
        <FeatureListFields
          features={data.subclass.features}
          onChange={(features) => setSubclass({ features })}
          levelMode={subclassLevels ? { type: 'select', levels: subclassLevels } : { type: 'single' }}
          grantLang={lang}
          counters={counterChoices(subclassClass?.counters ?? [], lang)}
          dictionary={dictionary}
        />,
        (draft) => featureProblem(draft.subclass.features, dictionary, subclassLevels ?? undefined) ?? featureGrantProblem(draft.subclass.features, lang, dictionary),
        undefined,
        true,
      ),
    );
  }

  if (kind === 'species') {
    const setSpecies = setForm('species');
    steps.push(
      basicsStep(<SpeciesFields form={data.species} onChange={setSpecies} dictionary={dictionary} />, (draft) => speciesProblem(draft.species, dictionary)),
      step(
        'traits',
        t.steps.traits,
        <FeatureListFields features={data.species.traits} onChange={(traits) => setSpecies({ traits })} levelMode={{ type: 'single' }} grantLang={lang} traitOptions gifts={gifts} dictionary={dictionary} />,
        (draft) => featureProblem(draft.species.traits, dictionary) ?? featureGrantProblem(draft.species.traits, lang, dictionary),
        undefined,
        true,
      ),
    );
  }

  if (kind === 'background') {
    const setBackground = setForm('background');
    steps.push(
      basicsStep(<BackgroundFields form={data.background} onChange={setBackground} dictionary={dictionary} feats={featsWithVariants} choiceFeats={allFeats} affected={
          storedId && session.initial.background.abilityScores.some((ability) => !data.background.abilityScores.includes(ability)) ? (
            <AffectedCharacters campaignId={props.campaignId} keys={keys} contentId={storedId} allowed={data.background.abilityScores} dictionary={dictionary} lang={lang} />
          ) : null
        } />, (draft) =>
        backgroundProblem(draft.background, dictionary, featsWithVariants),
      ),
      step('equipment', t.steps.toolsEquipment, equipmentFields(data.background, setBackground, true), (draft) => equipmentProblem(draft.background)),
      step('grants', t.steps.grants, <GrantEditor grants={data.background.grants} onChange={(grants) => setBackground({ grants })} lang={lang} dictionary={dictionary} gifts={gifts} />, (draft) => {
        const problem = grantProblem(draft.background.grants, lang);
        return problem ? dictionary.contentWizard.grants.problems[problem] : null;
      }),
    );
  }

  if (kind === 'feat') {
    const setFeat = setForm('feat');
    steps.push(
      basicsStep(<FeatFields form={data.feat} onChange={setFeat} dictionary={dictionary} />),
      step(
        'benefits',
        t.steps.benefits,
        <FeatureListFields features={data.feat.benefits} onChange={(benefits) => setFeat({ benefits })} levelMode={{ type: 'none' }} grantLang={lang} gifts={gifts} dictionary={dictionary} />,
        (draft) => featureProblem(draft.feat.benefits, dictionary) ?? featureGrantProblem(draft.feat.benefits, lang, dictionary),
        undefined,
        true,
      ),
    );
  }

  if (kind === 'language') {
    const setLanguage = setForm('language');
    steps.push(basicsStep(<LanguageFields form={data.language} onChange={setLanguage} dictionary={dictionary} />));
  }

  // -------------------------------------------------------------------------
  // Saving
  // -------------------------------------------------------------------------

  /** Payloads to store, or the parser's problems */
  const buildPayloads = (lineageId: string, profileId: string): { main: EntryPayload; gm: EntryPayload | null } | { problems: string[] } => {
    let main: EntryPayload;
    let gm: EntryPayload | null = null;
    if (kind === 'commoner') {
      main = entryPayload(lineageId, data.name, data.description, commonerProfileData(data.commoner, lang), lang);
      gm = entryPayload(lineageId, data.name, data.commoner.gmNotes, commonerGmData(data.commoner, profileId, lang), lang);
    } else {
      const source = data.source.kind === 'none' ? {} : { source: { kind: data.source.kind, text: data.source.text.trim() } };
      main = keepAiMark({ ...entryPayload(lineageId, data.name, data.description, draftData(kind, data, lang), lang), ...source }, stored.current);
    }
    const problems = [main, ...(gm ? [gm] : [])].flatMap((payload) => {
      const result = parseContentPayload(LIBRARY_CONTENT, kind, payload);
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
      setNotice({ tone: 'danger', message: formatMessage(t.invalid, { problems: problemFields(payloads.problems) }) });
      setSubmitting(false);
      return;
    }
    try {
      // Unlocked content gets its visibility from the unlock: 'party' for all characters;
      // for parties and characters reconcileUnlocks encrypts it for the players in scope
      const visibility: CampaignContentVisibility =
        kind === 'commoner'
          ? data.commoner.revealed
            ? 'party'
            : 'gm'
          : unlockable && rule
            ? unlockForAll
              ? 'party'
              : data.visibility === 'selected'
                ? 'selected'
                : 'gm'
            : data.visibility;
      const previous = current?.main ?? null;
      const main = await saveWithRetry(() =>
        saveCampaignContent(
          LIBRARY_CONTENT,
          { campaignId: props.campaignId, kind, visibility, payload: payloads.main, ...(previous ? { previous } : { id: profileId }) },
          keys,
          identity,
        ),
      );
      // A retry after a later failure updates the stored rows instead of creating new ones
      stored.current = { lineageId, main, gm: current?.gm ?? null, ...(payloads.main.ai ? { ai: payloads.main.ai } : {}) };

      if (payloads.gm) {
        const previousGm = current?.gm ?? null;
        const gmPayload = payloads.gm;
        const gm = await saveWithRetry(() =>
          saveCampaignContent(LIBRARY_CONTENT, { campaignId: props.campaignId, kind, visibility: 'gm', payload: gmPayload, ...(previousGm ? { previous: previousGm } : {}) }, keys, identity),
        );
        stored.current = { ...stored.current, gm };
      }

      // Campaign content the entry needs (origin feat, class, items) follows its unlock;
      // a variant stands in for everyone, so what it needs is unlocked for all characters
      const known = new Set(library.entries.map((entry) => entry.id));
      const needed = isCharacterOptionKind(kind) ? contentDependencies({ kind, payload: payloads.main }).filter((id) => known.has(id)) : [];
      const ruleChanged = unlockable && JSON.stringify(rule) !== JSON.stringify(unlockRule ?? null);
      const variantNeeds = isVariant && needed.some((id) => !library.ruleset.manifest.characterOptions[id]);
      if (variantKey || ruleChanged || (unlockable && rule && needed.length > 0) || variantNeeds) {
        await updateRulesetManifest(props.campaignId, keys, identity, library.ruleset, (manifest) => {
          let next = manifest;
          if (variantKey) next = withVariants(next, { [variantKey]: main.id });
          if (unlockable) next = setCharacterOption(next, [main.id, ...(rule ? needed : [])], rule);
          if (isVariant) next = unlockForCharacters(next, needed);
          return next;
        });
        // Visibility and recipients follow the unlock rules
        await reconcileUnlocks(props.campaignId, keys, identity);
      }
      clearEditTarget();
      setDone(true);
    } catch (err) {
      console.error('[content] Saving failed:', err);
      // The server says why it refused; without its words it was the connection
      setNotice({ tone: 'danger', message: (err instanceof ContentRequestError && err.message) || t.saveFailed });
      setSubmitting(false);
    }
  };

  // -------------------------------------------------------------------------
  // Preview
  // -------------------------------------------------------------------------

  const previewForm = kind === 'creature' ? data.creature : kind === 'commoner' ? data.commoner.statBlock : null;
  const aside = commonerBuild?.aside ? commonerBuild.aside : previewForm ? (
    data.name.trim() ? (
      <StatBlock name={{ [lang]: data.name.trim() }} data={creatureToMonster(previewForm, lang)} locale={lang} dictionary={dictionary} />
    ) : (
      <p className="text-xs text-fg-muted">{t.preview.empty}</p>
    )
  ) : undefined;

  const title = (isNew ? t.titles.new : t.titles.edit)[kind];
  const languageName = (t.languages as Partial<Record<string, string>>)[lang] ?? lang;

  return (
    <div className="realm-content-form">
      <Wizard<ContentDraft>
        title={title}
        subject={data.name.trim() || undefined}
        subtitle={formatMessage(t.subtitle, { language: languageName })}
        steps={steps}
        data={data}
        onUpdate={update}
        labels={dictionary.wizard}
        submitLabel={t.submit}
        submittingLabel={t.submitting}
        isSubmitting={submitting || done}
        onSubmit={() => void submit()}
        cancelHref={props.cancelHref}
        isDirty={!done && !leaveTo && JSON.stringify(data) !== initialJson}
        notice={notice}
        aside={aside}
        navFooterNote={<p className="text-2xs text-fg-muted">{t.navNote}</p>}
        requestedStep={requestedStep}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

function Loader({ props, identity }: { props: ContentWizardProps; identity: Identity }) {
  const dictionary = getTranslations(props.lang);
  const t = dictionary.contentWizard;
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    openSession(props, identity)
      .then((next) => active && setState(next))
      .catch((err) => {
        console.error('[content] Opening the wizard failed:', err);
        if (active) setState({ kind: 'failed', reload: err instanceof CodeFileError });
      });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the page props never change; the identity is fixed once unlocked
  }, [identity, attempt]);

  const retry = () => {
    setState({ kind: 'loading' });
    setAttempt((count) => count + 1);
  };

  if (state.kind === 'loading') {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  if (state.kind !== 'ready') {
    const message = state.kind === 'missing' ? t.editMissing : state.kind === 'not-found' ? t.notFound : state.reload ? dictionary.ui.partFailed : t.loadFailed;
    return (
      <div className="space-y-3">
        <BackLink labels={dictionary.ui} fallback={props.cancelHref} fallbackName={dictionary.contentManager.heading} />
        <Alert tone={state.kind === 'failed' ? 'danger' : 'info'}>{message}</Alert>
        {state.kind === 'failed' && (
          <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={state.reload ? reloadPage : retry}>
            {state.reload ? dictionary.ui.reload : dictionary.srdEntry.retry}
          </Button>
        )}
      </div>
    );
  }
  return <Editor props={props} identity={identity} session={state.session} dictionary={dictionary} />;
}

function ContentWizard(props: ContentWizardProps) {
  const dictionary = getTranslations(props.lang);
  // Taken once: the handoff is read and removed on first use; the template stays with this page for a reload
  const [withPrefill] = useState<ContentWizardProps>(() => {
    const kind = props.mode.type === 'new' ? props.kind : null;
    const prefillName = kind ? takeHandoff(contentNameTarget(props.campaignId, kind), CONTENT_NAME_MAX) : null;
    const prefill = kind ? takeContentDetails(props.campaignId, kind) : {};
    const template = kind ? takePageHandoff(contentTemplateTarget(props.campaignId, kind), CONTENT_NAME_MAX) : null;
    return { ...props, ...(template && props.mode.type === 'new' ? { mode: { ...props.mode, template } } : {}), ...(prefillName ? { prefillName } : {}), ...(Object.keys(prefill).length > 0 ? { prefill } : {}) };
  });
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Loader props={withPrefill} identity={identity} />}
    </IdentityGate>
  );
}

export default withSrdNames(ContentWizard);
