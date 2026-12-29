/**
 * CharacterWizard: creates or continues an end-to-end encrypted character
 * (plan section 9). Starting levels 1 to 20 (or the campaign's limit) with
 * subclass, class options and spells as sub-steps of the class.
 *
 * - Runs behind IdentityGate; all crypto happens in the browser.
 * - Drafts are saved automatically, at most once every 2 seconds
 *   (plan section 6.9). Only sections whose content changed are written.
 * - A complete character is stored only when the player saves: a class tried
 *   out and given up never reaches the sheet. The state before is kept as a
 *   checkpoint first; without it nothing is stored.
 *   The character row is created with the first save; the URL then switches
 *   to the edit page, so a reload continues the draft.
 * - `card` is saved once the character has a name (the card parser requires
 *   one); the dashboard shows nameless drafts as "Unnamed draft".
 * - Completing requires `validateCharacterBuild` without errors or open
 *   points; the DM approval follows in phase 8.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { withRules } from '../../base/withRules';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import Toggle from '../../base/Toggle';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import EditGate from '../EditGate';
import RekeyNotice from '../RekeyNotice';
import CharacterSheetView, { AbilityGrid, CombatStats } from '../CharacterSheetView';
import { createRulesLabels, type RulesLabels } from '../labels';
import { StepDetails } from './StepDetails';
import type { CharacterDraft, PlayerOnly, StepProps } from './types';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/identity';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { Identity } from '../../../lib/crypto/identity';
import type { CharacterRecord, WizardCampaign } from '../../../lib/characters/wire';
import { toConformRules, toRulesOptions, wizardRulesOptions, type CampaignCharacterRules } from '../../../lib/campaign/rules';
import { reportSheetSave } from '../logReport';
import { showFailure, showToast } from '../../../lib/ui/toast';
import { localize, parseContentRef } from '../../../lib/srd/content';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import { premadeDraftValues, type PremadeCharacter } from '../../../lib/premade/premade';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignPath } from '../../../lib/campaign/invites';
import { characterEditPath, characterPath } from '../../../lib/characters/paths';
import {
  assignSections,
  CharacterApiError,
  createCharacter,
  createCheckpoint,
  newSectionHandle,
  openOwnSection,
  saveSectionWithLog,
  setCharacterStatus,
  type SectionHandle,
  type SectionValues,
  setCharacterReserve,
  deletePortrait,
} from '../../../lib/characters/client';
import { replacedPictures } from '../../../lib/characters/replacedPictures';
import { withCurrentRefs, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import { collectReferences, relinkFormerRefs } from '../../../lib/rules/srd521/references';
import CampaignRulesGate from '../CampaignRulesGate';
import StepParty, { type WizardParties } from './StepParty';
import { BuildIssues, stepLabelsOf, useBuildSteps } from './buildSteps';
import { ChecklistButton, ChecklistPanel, openTask } from './WizardChecklist';
import { firstOpen } from '../../../lib/characters/wizardChecklist';
import { RollStreamProvider } from '../../play/RollStream';
import { usePartyData } from '../../campaign/workspace/usePartyData';
import { joinParty, partiesOf } from '../../../lib/campaign/parties';
import { forgetDraftCampaign, readDraftCampaign, rememberDraftCampaign } from '../../../lib/characters/draftCampaign';
import { queueToast } from '../../../lib/ui/toast';
import CampaignSharing from '../CampaignSharing';
import { opensNothingNew } from '../../../lib/characters/editing';
import { resolveBuild, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import { isComplete, validateCharacterBuild } from '../../../lib/rules/srd521/validate';
import { createEmptyBuild } from '../../../lib/rules/srd521/index';
import { isEmptyProfile, parseCharacterCard, parseCharacterProfile, parseCharacterSheet, parseCharacterStory, SECTION_VERSION, STORY_FIELDS, type StoryField } from '../../../lib/rules/srd521/parse';
import type { CharacterSectionName } from '../../../lib/crypto/characterSections';

const AUTOSAVE_INTERVAL_MS = 2000;

interface CharacterWizardProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  /** Existing character (edit page), or null for a new one */
  record: CharacterRecord | null;
  /** Campaign the character joins when completed (`?campaign=`) */
  campaign: WizardCampaign | null;
  cancelHref: string;
  /** Premade template to start from (`?premade=`); null if none or unknown */
  premade?: PremadeCharacter | null;
  /** True if `?premade=` named a template that doesn't exist (anymore) */
  premadeMissing?: boolean;
  /** Rules of the campaign the character already plays in: saved sheets are checked for the log */
  assignedRules?: CampaignCharacterRules | null;
  /** Campaign the character already plays in: the wizard gets a sharing step */
  assignedCampaign?: { id: string; title: string } | null;
}

/** Step the edit wizard reopens on after a reload (`?step=`) */
const STEP_PARAM = 'step';

const emptyStory = (): Record<StoryField, string> =>
  Object.fromEntries(STORY_FIELDS.map((field) => [field, ''])) as Record<StoryField, string>;

const emptyDraft = (): CharacterDraft => ({ build: createEmptyBuild(), notes: '', name: '', portrait: null, story: emptyStory(), references: {} });

/** A new draft from a premade template, adapted to the campaign's ability methods */
function premadeDraft(premade: PremadeCharacter, lang: Locale, campaign: WizardCampaign | null): CharacterDraft {
  const values = premadeDraftValues(premade, lang, campaign ? wizardRulesOptions(campaign.rules).abilityMethods : undefined);
  return { ...emptyDraft(), ...values };
}

/** How a DM role's edit of a player's character differs from the owner's own */
export interface ForPlayer {
  playerOnly: PlayerOnly;
  /** One line beside the saved state: who takes the change over */
  hint: string;
  /** What the DM should know before editing */
  notice: string | null;
  /** Stores the draft for the player instead of the sections */
  save: (draft: CharacterDraft) => Promise<void>;
  doneHref: string;
}

/** Section values of a draft; `card` is null while the character has no name */
export function toSections(draft: CharacterDraft, labels: RulesLabels, resolved: ResolvedBuild, content: RulesContent) {
  const name = draft.name.trim();
  const card: SectionValues['card'] | null = name
    ? {
        version: SECTION_VERSION,
        name,
        portrait: draft.portrait,
        ...(draft.art ? { art: draft.art } : {}),
        classLabel: labels.classes(resolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))),
        speciesLabel: resolved.species ? labels.text(resolved.species.name) : '',
        level: draft.build.level,
      }
    : null;
  const sheet: SectionValues['sheet'] = { version: SECTION_VERSION, build: draft.build, notes: draft.notes };
  const references = collectReferences(draft.build, content, draft.references);
  if (Object.keys(references).length > 0) sheet.references = references;
  if (draft.companions && draft.companions.length > 0) sheet.companions = draft.companions;
  const profile = draft.profile ? parseCharacterProfile(draft.profile) : null;
  const keepProfile = profile !== null && !isEmptyProfile(profile);
  const hasStory = keepProfile || STORY_FIELDS.some((field) => draft.story[field].trim() !== '');
  const story: SectionValues['story'] | null = hasStory
    ? { version: SECTION_VERSION, fields: draft.story, ...(keepProfile ? { profile } : {}) }
    : null;
  return { card, sheet, story };
}

type SaveState = { kind: 'idle' | 'pending' | 'saving' | 'saved' } | { kind: 'failed'; message: string };

export interface Stored {
  id: string;
  publicId: string;
  keyVersion: number;
  handles: Partial<Record<CharacterSectionName, SectionHandle>>;
  /** JSON of the last saved value per section, to skip unchanged sections */
  saved: Partial<Record<CharacterSectionName, string>>;
}

/** True when the build names campaign content (class, background, species or any pick) */
function usesCampaignContent(build: CharacterBuild): boolean {
  const values = [build.class, build.background, build.species, ...Object.values(build.choices).flat()];
  return values.some((value) => typeof value === 'string' && parseContentRef(value)?.source === 'campaign');
}

export function Editor({
  lang,
  identity,
  content,
  dictionary,
  initial,
  initialStored,
  campaign,
  cancelHref,
  parties,
  levelLocked = false,
  campaignId = null,
  assignedRules = null,
  sharing = null,
  initialReserve = false,
  forPlayer = null,
}: {
  /** A DM role edits a player's character (PlayerCharacterEditor.tsx) */
  forPlayer?: ForPlayer | null;
  /** The stored character is parked in reserve (plan 20261214_plan_character_handover.md) */
  initialReserve?: boolean;
  campaign: WizardCampaign | null;
  assignedRules?: CampaignCharacterRules | null;
  /** The stored character in its campaign: sharing toggles as a step */
  sharing?: { record: CharacterRecord; campaign: { id: string; title: string } } | null;
  /** Campaign the character plays in or joins: its dice stream shows the rolls */
  campaignId?: string | null;
  /** Complete characters gain levels through the level-up wizard only (plan level-up 4.3) */
  levelLocked?: boolean;
  /** Party choice in a campaign that has parties */
  parties?: WizardParties;
  lang: Locale;
  identity: Identity;
  content: RulesContent;
  dictionary: TranslationDictionary;
  initial: CharacterDraft;
  initialStored: Stored | null;
  cancelHref: string;
}) {
  const t = dictionary.characterWizard;
  const [data, setData] = useState<CharacterDraft>(initial);
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, data.references), [dictionary, lang, content, data.references]);
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' });
  // "Saving..." shows only when a save takes longer than a moment; until then the changes count as unsaved ([UI-6])
  const showSaving = useDelayedFlag(saveState.kind === 'saving');
  const shownKind = saveState.kind === 'saving' && !showSaving ? 'pending' : saveState.kind;
  // Choices from a previous campaign that this campaign has a copy of: the
  // player decides whether to use it (plan section 7.9).
  const [notice, setNotice] = useState<WizardNotice | null>(() => {
    if (forPlayer?.notice) return { tone: 'warning', message: forPlayer.notice };
    // A draft for a campaign opened without it (another browser): its campaign picks can't resolve
    if (!campaignId && usesCampaignContent(initial.build)) return { tone: 'warning', message: t.campaignContext.missing };
    const { relinked } = relinkFormerRefs(initial.build, content);
    if (relinked === 0) return null;
    return {
      tone: 'info',
      message: formatMessage(dictionary.characterWizard.relink.text, { count: relinked }),
      action: {
        label: dictionary.characterWizard.relink.apply,
        onClick: () => {
          setNotice(null);
          setData((previous) => ({ ...previous, build: relinkFormerRefs(previous.build, content).build }));
        },
      },
    };
  });
  const [submitting, setSubmitting] = useState(false);
  // DM roles park a new character in reserve for a later player (plan 20261214_plan_character_handover.md)
  const [reserve, setReserve] = useState(initialReserve);
  const changeReserve = (next: boolean) => {
    setReserve(next);
    const target = stored.current;
    if (!target || !campaign?.dm) return;
    // A stored character changes its reserve at once; a new one is created in reserve
    setCharacterReserve(target.id, next ? campaign.id : null).catch((err) => {
      console.error('[characters] Changing the reserve failed:', err);
      setReserve(!next);
      showFailure(err, dictionary.characters.handover.reserveFailed, err instanceof CharacterApiError && err.status !== 500);
    });
  };

  const stored = useRef<Stored | null>(initialStored);
  const latest = useRef(data);
  latest.current = data;
  const saving = useRef<Promise<void> | null>(null);
  const lastSaveAt = useRef(0);
  const blocked = useRef(false);
  /** Why the last save failed */
  const failure = useRef<CharacterApiError | null>(null);
  // A complete character being edited: saved from every step, and only then. A new one
  // becomes that once finished, also when joining failed and the page stays open
  const [finished, setFinished] = useState<CharacterDraft | null>(null);
  const editing = finished !== null || (initialStored !== null && levelLocked);

  // In a campaign the wizard applies its rules (plan section 6.5).
  const rulesOptions = useMemo(() => (campaign ? wizardRulesOptions(campaign.rules) : {}), [campaign]);
  const update = (patch: Partial<CharacterDraft>) => {
    setNotice(null);
    setData((previous) => ({ ...previous, ...patch }));
  };
  const storedPortrait = useRef(initialStored ? (initial.portrait?.path ?? null) : null);
  const [pictures] = useState(() => replacedPictures((path) => void deletePortrait(path)));
  const build = useBuildSteps({ data, update, content, labels, dictionary, rulesOptions, levelLocked: levelLocked || editing, pictures, playerOnly: forPlayer?.playerOnly });
  const { resolved, sheet, issues } = build;
  const storedIssues = useMemo(() => validateCharacterBuild((finished ?? initial).build, content, rulesOptions), [finished, initial, content, rulesOptions]);
  const mayStore = data.name.trim() !== '' && opensNothingNew(storedIssues, issues);

  // A new character has nothing saved yet: a draft prefilled from a premade
  // template counts as changed, so autosave and finishing store it.
  const savedSnapshot = useRef(JSON.stringify(initialStored ? initial : emptyDraft()));
  const dirty = JSON.stringify(data) !== savedSnapshot.current;

  // A draft for a campaign remembers it (and the chosen parties) in this browser,
  // so opening it again later keeps the campaign's content (draftCampaign.ts)
  const chosenParties = parties && !parties.memberId ? parties.chosen : null;
  const noteCampaign = () => {
    if (campaign && stored.current && chosenParties) rememberDraftCampaign(stored.current.id, { campaign: campaign.publicId, parties: chosenParties });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the campaign is fixed for the wizard; only a new party choice is remembered
  useEffect(noteCampaign, [chosenParties]);

  /** Writes every changed section of the latest draft */
  const persist = useCallback(async () => {
    const draft = latest.current;
    const snapshot = JSON.stringify(draft);
    if (snapshot === savedSnapshot.current || blocked.current) return;
    if (!draft.build.class && !stored.current) return; // nothing worth saving yet
    setSaveState({ kind: 'saving' });
    failure.current = null;
    try {
      if (forPlayer) {
        await forPlayer.save(draft);
        savedSnapshot.current = snapshot;
        setSaveState({ kind: 'saved' });
        return;
      }
      if (editing && stored.current) await createCheckpoint(stored.current.id, 'before_change');
      if (!stored.current) {
        const created = await createCharacter(reserve && campaign?.dm ? campaign.id : undefined);
        stored.current = { ...created, handles: {}, saved: {} };
        // The template only seeds a new character; the edit page doesn't need it.
        const search = new URLSearchParams(window.location.search);
        search.delete('premade');
        const query = search.toString();
        window.history.replaceState(window.history.state, '', characterEditPath(created.publicId) + (query ? `?${query}` : ''));
        noteCampaign();
      }
      const target = stored.current;
      let sections = toSections(draft, labels, resolveBuild(draft.build, content), content);
      const base = { ...target.saved };
      const store = async () => {
        for (const section of ['sheet', 'card', 'story'] as const) {
          const value = sections[section];
          if (!value) continue;
          const json = JSON.stringify(value);
          if (target.saved[section] === json) continue;
          const handle = target.handles[section] ?? newSectionHandle(target.keyVersion);
          const previous = target.saved[section];
          const saved = await saveSectionWithLog(target.id, section, value as SectionValues[typeof section], handle, identity, !editing);
          target.handles[section] = saved.handle;
          target.saved[section] = json;
          // A character in a campaign: the log entry gets the changes and the rule check
          const rules = assignedRules ?? campaign?.rules;
          if (section === 'sheet' && saved.logId && campaignId && rules) {
            const after = value as SectionValues['sheet'];
            await reportSheetSave({
              campaignId,
              logId: saved.logId,
              identity,
              characterName: draft.name.trim() || null,
              before: previous ? parseCharacterSheet(JSON.parse(previous)) : null,
              after,
              content,
              labels,
              dictionary,
              options: { ...toRulesOptions(rules), maxStartingLevel: undefined, maxLevel: after.build.level },
              conform: toConformRules(rules, false),
            });
          }
        }
      };
      try {
        await store();
      } catch (err) {
        // Another device of the owner took over what a DM role changed: typed text must not be lost for that
        if (!editing || !(err instanceof CharacterApiError && err.status === 409) || !sections.card) throw err;
        const read = (json: string | undefined): unknown => (json === undefined ? null : JSON.parse(json));
        const [card, sheet, story] = [parseCharacterCard(read(base.card)), parseCharacterSheet(read(base.sheet)), parseCharacterStory(read(base.story))];
        if (!card || !sheet) throw err;
        const { onTopOfNewer } = await import('../../../lib/characters/mergeOwn');
        const newer = await onTopOfNewer(target.id, target.keyVersion, { card, sheet, story }, { card: sections.card, sheet: sections.sheet, story: sections.story }, identity);
        if (!newer) throw err;
        target.handles = { ...target.handles, ...newer.handles };
        target.saved = { ...target.saved, card: JSON.stringify(newer.stored.card), sheet: JSON.stringify(newer.stored.sheet), ...(newer.stored.story ? { story: JSON.stringify(newer.stored.story) } : {}) };
        sections = newer.sections;
        await store();
      }
      if (sections.card) {
        storedPortrait.current = sections.card.portrait?.path ?? null;
        pictures.stored(storedPortrait.current);
      }
      savedSnapshot.current = snapshot;
      setSaveState({ kind: JSON.stringify(latest.current) === snapshot ? 'saved' : 'pending' });
    } catch (err) {
      const message = err instanceof CharacterApiError ? err.message : dictionary.characters.errors.saveFailed;
      // A conflict means another tab wrote newer revisions; stop instead of overwriting.
      if (err instanceof CharacterApiError && err.status === 409) blocked.current = true;
      failure.current = new CharacterApiError(err instanceof CharacterApiError ? err.status : 500, message);
      setSaveState({ kind: 'failed', message });
    } finally {
      lastSaveAt.current = Date.now();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- noteCampaign reads only the campaign and the parties, which the list covers
  }, [content, identity, labels, dictionary, assignedRules, campaign, campaignId, reserve, pictures, editing, forPlayer]);

  const runSave = useCallback(() => {
    if (saving.current) return saving.current;
    const run = persist().finally(() => (saving.current = null));
    saving.current = run;
    return run;
  }, [persist]);

  // Throttled autosave of drafts: at most one save every AUTOSAVE_INTERVAL_MS
  useEffect(() => {
    if (editing || !dirty || blocked.current) return;
    setSaveState((state) => (state.kind === 'saving' ? state : { kind: 'pending' }));
    const wait = Math.max(AUTOSAVE_INTERVAL_MS - (Date.now() - lastSaveAt.current), 300);
    const timer = window.setTimeout(() => void runSave(), wait);
    return () => window.clearTimeout(timer);
  }, [data, dirty, runSave, editing]);

  const stepProps: StepProps = { data, update, content, resolved, labels, t, dictionary, pictures, playerOnly: forPlayer?.playerOnly };

  /**
   * Before a share changes: store open edits (re-encrypting must start from
   * the latest revisions) and come back to the sharing step after the reload
   */
  const saveBeforeShare = async () => {
    await saving.current;
    if (JSON.stringify(latest.current) !== savedSnapshot.current) {
      if (!mayStore) throw new CharacterApiError(409, t.validation.incomplete);
      await runSave();
    }
    if (blocked.current) throw new CharacterApiError(409, dictionary.characters.errors.revisionConflict);
    if (failure.current) throw failure.current;
    const url = new URL(window.location.href);
    url.searchParams.set(STEP_PARAM, 'sharing');
    window.history.replaceState(window.history.state, '', url);
  };

  // Reopen the step named in the address once (after a share changed)
  const [requestedStep, setRequestedStep] = useState(() => {
    const key = new URLSearchParams(window.location.search).get(STEP_PARAM);
    return key ? { key, nonce: 1 } : null;
  });
  // The checklist opens steps from outside the step content (S5)
  const jump = useCallback((key: string) => setRequestedStep((previous) => ({ key, nonce: (previous?.nonce ?? 1) + 1 })), []);

  const steps: WizardStep<CharacterDraft>[] = [
    ...(parties && parties.data.parties.length > 0
      ? [{ key: 'party', label: t.steps.party, render: () => <StepParty parties={parties} t={t.partyStep} labels={dictionary.parties} /> }]
      : []),
    build.classStep,
    build.originStep,
    build.abilitiesStep,
    build.alignmentStep,
    {
      key: 'details',
      label: t.steps.details,
      validate: (draft) => (draft.name.trim() ? null : t.validation.nameRequired),
      render: () => <StepDetails {...stepProps} />,
    },
    ...(sharing
      ? [
          {
            key: 'sharing',
            label: t.steps.sharing,
            render: () => (
              <div className="space-y-6">
                <WizardStepHeader title={t.sharingStep.title} description={t.sharingStep.text} />
                <CampaignSharing record={sharing.record} identity={identity} campaign={sharing.campaign} beforeChange={saveBeforeShare} dictionary={dictionary} />
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'summary',
      label: t.steps.summary,
      hideAside: true,
      validate: () => (isComplete(issues) ? null : t.validation.incomplete),
      render: ({ goTo }) => renderSummary(goTo),
    },
  ];

  const stepLabels = stepLabelsOf(steps);
  const checklistProps = { items: build.checklist, stepLabels, labels, dictionary, goTo: jump };

  function renderSummary(goTo: (key: string) => void) {
    return (
      <div className="space-y-6">
        <WizardStepHeader title={t.summaryStep.title} description={t.summaryStep.text} />
        <BuildIssues issues={issues} labels={labels} t={t.summaryStep} issueTarget={build.issueTarget} stepLabels={stepLabels} goTo={goTo} />
        <h3 className="font-serif text-xl font-bold text-heading">{data.name || dictionary.characters.card.unnamed}</h3>
        <CharacterSheetView sheet={sheet} content={content} labels={labels} dictionary={dictionary} />
      </div>
    );
  }

  /** Assigns the completed character; on failure it stays complete and can be brought later */
  const joinCampaign = async (target: Stored, context: WizardCampaign): Promise<boolean> => {
    const { card, sheet } = target.handles;
    try {
      if (!card || !sheet) throw new CharacterApiError(422, dictionary.characters.errors.sectionsMissing);
      const keys = await ensureCampaignKeys(context.id, identity);
      if (!keys.keys.campaign || !keys.state.dmPublicKeys) throw new CharacterApiError(409, dictionary.characters.campaign.waitingForKey);
      await assignSections(target.id, { card, sheet }, keys);
      forgetDraftCampaign(target.id);
      // Parties chosen before the character was in the campaign
      if (parties && !parties.memberId) {
        for (const partyId of parties.chosen) {
          await joinParty(context.id, partyId, target.id).catch((err) => {
            console.error('[characters] Asking to join a party failed:', err);
            const party = parties.data.parties.find((entry) => entry.id === partyId);
            queueToast(formatMessage(t.partyStep.joinFailed, { party: party ? parties.data.nameOf(party.name) : dictionary.parties.unknownParty }), 'warning');
          });
        }
      }
      return true;
    } catch (err) {
      const reason = err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : dictionary.characters.campaign.assignFailed;
      setNotice({ tone: 'warning', message: formatMessage(t.campaignContext.notJoined, { campaign: context.title, reason }) });
      setSubmitting(false);
      return false;
    }
  };

  // "Back" may bring this page back as it was left, still submitting: it starts over with what is stored
  useEffect(() => {
    if (!submitting) return;
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [submitting]);

  const handleSubmit = async () => {
    setSubmitting(true);
    setNotice(null);
    try {
      await saving.current;
      await runSave();
      if (failure.current) throw failure.current;
      if (blocked.current || !stored.current) throw new CharacterApiError(409, dictionary.characters.errors.revisionConflict);
      if (!failure.current && JSON.stringify(latest.current) !== savedSnapshot.current) await runSave();
      // Leaving now would lose what was not stored
      if (failure.current) throw failure.current;
      if (forPlayer) {
        window.location.assign(forPlayer.doneHref);
        return;
      }
      await setCharacterStatus(stored.current.id, 'complete');
      setFinished(latest.current);
      savedSnapshot.current = JSON.stringify(latest.current);
      if (campaign) {
        const joined = await joinCampaign(stored.current, campaign);
        if (!joined) return;
        window.location.assign(campaignPath(campaign.publicId));
        return;
      }
      window.location.assign(characterPath(stored.current.publicId));
    } catch (err) {
      setNotice({ tone: 'danger', message: err instanceof CharacterApiError ? err.message : dictionary.characters.errors.saveFailed });
      setSubmitting(false);
    }
  };

  /** Cancel gives the unsaved changes up, and with them pictures no stored card names */
  const discard = () => {
    pictures.stored(storedPortrait.current);
    const path = latest.current.portrait?.path;
    if (path && path !== storedPortrait.current) void deletePortrait(path);
  };

  const statusText =
    saveState.kind === 'failed'
      ? formatMessage(t.autosave.failed, { error: saveState.message })
      : editing && shownKind !== 'saving'
        ? t.autosave[dirty ? 'editingChanged' : 'editing']
        : t.autosave[shownKind === 'idle' && dirty ? 'pending' : shownKind];

  const preview = resolved.classEntry ? (
    <div className="space-y-4">
      <div>
        <span className="block font-serif font-bold text-heading truncate">{data.name || dictionary.characters.card.unnamed}</span>
        <span className="block text-2xs text-fg-muted">
          {[labels.text(resolved.species?.name), labels.classes(resolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))), formatMessage(t.preview.level, { level: data.build.level })]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <AbilityGrid sheet={sheet} labels={labels} />
      <CombatStats sheet={sheet} labels={labels} dictionary={dictionary} />
    </div>
  ) : (
    <p className="text-xs text-fg-muted">{t.preview.empty}</p>
  );
  // The checklist beside the card, the preview below it (S5)
  const aside = (
    <div className="space-y-6">
      <ChecklistPanel {...checklistProps} />
      <div className="border-t border-line-subtle pt-4">
        <span className="mb-3 block text-2xs font-bold uppercase tracking-wider text-fg-muted">{dictionary.wizard.previewTitle}</span>
        {preview}
      </div>
    </div>
  );

  return (
    <RollStreamProvider campaignId={campaignId} identity={identity} characterName={data.name.trim()} labels={dictionary.rollStream}>
    <Wizard
      title={initialStored ? t.editTitle : t.createTitle}
      subtitle={campaign ? formatMessage(t.campaignContext.subtitle, { campaign: campaign.title }) : t.subtitle}
      icon="user-plus"
      steps={steps}
      data={data}
      onUpdate={update}
      labels={dictionary.wizard}
      submitLabel={editing ? dictionary.wizard.save : t.submit}
      submittingLabel={editing ? dictionary.wizard.saving : t.submitting}
      saveAnytime={editing}
      requestedStep={requestedStep}
      search={t.search}
      isSubmitting={submitting}
      onSubmit={() => void handleSubmit()}
      cancelHref={cancelHref}
      isDirty={dirty && !submitting}
      onDiscard={discard}
      submitOpen={editing && mayStore}
      notice={notice}
      aside={aside}
      asideTitle={t.checklist.title}
      contentTop={
        <div className="mb-4 xl:hidden">
          <ChecklistButton {...checklistProps} />
        </div>
      }
      onIncomplete={() => {
        const first = firstOpen(build.checklist);
        if (first) openTask(first, jump);
      }}
      navFooterNote={
        <>
        {campaign?.dm && (
          <Toggle
            checked={reserve}
            onChange={changeReserve}
            label={dictionary.characters.handover.wizardToggle}
            description={dictionary.characters.handover.wizardHint}
            size="sm"
            className="mb-2"
          />
        )}
        {forPlayer && <p className="mb-1 text-2xs text-fg-muted">{forPlayer.hint}</p>}
        <p className={`flex items-center gap-1.5 text-2xs ${saveState.kind === 'failed' ? 'text-danger' : 'text-fg-muted'}`} aria-live="polite">
          <Icon name={shownKind === 'saving' ? 'loader' : shownKind === 'failed' ? 'alert-circle' : 'save'} className={shownKind === 'saving' ? 'animate-spin' : undefined} />
          {statusText}
        </p>
        </>
      }
    />
    </RollStreamProvider>
  );
}

/** The draft of stored sections */
export function draftOf(card: SectionValues['card'] | null, sheet: SectionValues['sheet'] | null, story: SectionValues['story'] | null): CharacterDraft {
  const draft = emptyDraft();
  if (sheet) {
    draft.build = sheet.build;
    draft.notes = sheet.notes;
    draft.references = sheet.references ?? {};
    if (sheet.companions) draft.companions = sheet.companions;
  }
  if (card) {
    draft.name = card.name;
    draft.portrait = card.portrait;
    if (card.art) draft.art = card.art;
  }
  if (story) {
    draft.story = { ...emptyStory(), ...story.fields };
    if (story.profile) draft.profile = story.profile;
  }
  return draft;
}

/** Decrypts an existing character into a draft */
async function openRecord(record: CharacterRecord, identity: Identity): Promise<{ draft: CharacterDraft; stored: Stored } | null> {
  const [card, sheet, story] = await Promise.all([
    openOwnSection(record.id, 'card', record.sections.card, identity),
    openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
    openOwnSection(record.id, 'story', record.sections.story, identity),
  ]);
  if ((!card.ok && card.reason === 'damaged') || (!sheet.ok && sheet.reason === 'damaged') || (!story.ok && story.reason === 'damaged')) {
    return null;
  }
  const stored: Stored = { id: record.id, publicId: record.publicId, keyVersion: record.keyVersion, handles: {}, saved: {} };
  if (sheet.ok) {
    stored.handles.sheet = sheet.handle;
    stored.saved.sheet = JSON.stringify(sheet.value);
  }
  if (card.ok) {
    stored.handles.card = card.handle;
    stored.saved.card = JSON.stringify(card.value);
  }
  if (story.ok) {
    stored.handles.story = story.handle;
    stored.saved.story = JSON.stringify(story.value);
  }
  return { draft: draftOf(card.ok ? card.value : null, sheet.ok ? sheet.value : null, story.ok ? story.value : null), stored };
}

function Loader({
  identity,
  record,
  premade,
  premadeMissing,
  assignedCampaign = null,
  ...rest
}: Omit<Parameters<typeof Editor>[0], 'initial' | 'initialStored' | 'sharing'> & {
  record: CharacterRecord | null;
  premade?: PremadeCharacter | null;
  premadeMissing?: boolean;
  assignedCampaign?: { id: string; title: string } | null;
}) {
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; draft: CharacterDraft; stored: Stored | null }>(() =>
    record
      ? { kind: 'loading' }
      : { kind: 'ready', draft: premade ? premadeDraft(premade, rest.lang, rest.campaign) : emptyDraft(), stored: null },
  );
  // Tell the player where the values come from, once per page load.
  useEffect(() => {
    if (record) return;
    const t = rest.dictionary.premade;
    if (premade) showToast(formatMessage(t.wizardNotice, { name: localize(premade.name, rest.lang) }), 'info', 8000);
    else if (premadeMissing) showToast(t.wizardUnavailable, 'warning', 8000);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the notice shows once per page load
  }, []);
  useEffect(() => {
    if (!record || record.rekeyRequired) return;
    void openRecord(record, identity).then((result) =>
      setState(
        result
          ? // Campaign content may have changed since the last save: picks name its current revision
            { kind: 'ready', draft: { ...result.draft, build: withCurrentRefs(result.draft.build, rest.content) }, stored: result.stored }
          : { kind: 'failed' },
      ),
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the content is fixed while the wizard is open
  }, [record, identity]);

  // Edits must not be saved with keys the former campaign still holds.
  if (record?.rekeyRequired) {
    return (
      <div className="max-w-xl mx-auto my-10">
        <RekeyNotice record={record} identity={identity} labels={rest.dictionary.characters.campaign} handoverLabels={rest.dictionary.characters.handover} />
      </div>
    );
  }
  if (state.kind === 'loading') {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }
  if (state.kind === 'failed') {
    return (
      <div className="max-w-xl mx-auto my-10">
        <Alert tone="danger">{rest.dictionary.characterWizard.loadFailed}</Alert>
      </div>
    );
  }
  const sharing = record?.campaignId && assignedCampaign && assignedCampaign.id === record.campaignId ? { record, campaign: assignedCampaign } : null;
  return (
    <Editor
      {...rest}
      identity={identity}
      initial={state.draft}
      initialStored={state.stored}
      initialReserve={Boolean(record?.reserveCampaignId)}
      levelLocked={record?.status === 'complete'}
      sharing={sharing}
    />
  );
}

type BodyProps = Omit<CharacterWizardProps, 'userId'> & { identity: Identity; dictionary: TranslationDictionary };

/** In a campaign: parties first, so the options follow the chosen parties */
function CampaignBody({ campaignId, ...props }: BodyProps & { campaignId: string }) {
  const data = usePartyData(campaignId, props.identity, props.lang);
  const memberId = props.record?.campaignId === campaignId ? props.record.id : null;
  // Parties chosen for this draft before it was closed (draftCampaign.ts)
  const [chosen, setChosen] = useState<string[]>(() => {
    const note = props.record && !memberId ? readDraftCampaign(props.record.id) : null;
    return note && note.campaign === props.campaign?.publicId ? note.parties : [];
  });
  // Requested memberships count in the wizard; the DM review counts accepted ones
  const partyIds = useMemo(() => (memberId ? partiesOf(memberId, data.memberships) : chosen), [memberId, data.memberships, chosen]);
  if (!data.ready && !data.failed) {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }
  return <Body {...props} campaignId={campaignId} partyIds={partyIds} parties={{ campaignId, data, memberId, chosen, setChosen }} />;
}

function Body({
  lang,
  identity,
  dictionary,
  sources,
  record,
  campaign,
  cancelHref,
  campaignId,
  partyIds,
  parties,
  premade,
  premadeMissing,
  assignedRules,
  assignedCampaign,
}: BodyProps & { campaignId: string | null; partyIds?: readonly string[]; parties?: WizardParties }) {
  return (
    <CampaignRulesGate sources={sources} campaignId={campaignId} characterId={record?.id ?? null} partyIds={partyIds} identity={identity} dictionary={dictionary}>
      {(content) => (
        <Loader
          lang={lang}
          identity={identity}
          content={content}
          dictionary={dictionary}
          record={record}
          campaign={campaign}
          cancelHref={cancelHref}
          parties={parties}
          campaignId={campaignId}
          premade={premade}
          premadeMissing={premadeMissing}
          assignedRules={assignedRules}
          assignedCampaign={assignedCampaign}
        />
      )}
    </CampaignRulesGate>
  );
}

function CharacterWizard({ userId, ...props }: CharacterWizardProps) {
  const dictionary = getTranslations(props.lang);
  const campaignId = props.campaign?.id ?? props.record?.campaignId ?? null;
  // A draft opened without `?campaign=` goes back to the campaign it was started for;
  // the server checks the membership again
  const [returning] = useState(() => {
    const { record } = props;
    if (props.campaign || !record || record.campaignId || record.status === 'complete') return null;
    const note = readDraftCampaign(record.id);
    if (!note) return null;
    const url = new URL(window.location.href);
    if (url.searchParams.has('campaign')) return null;
    url.searchParams.set('campaign', note.campaign);
    return url.pathname + url.search;
  });
  useEffect(() => {
    if (returning) window.location.replace(returning);
  }, [returning]);
  if (returning) {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }
  return (
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <EditGate record={props.record} identity={identity} lang={props.lang} edits>
          {campaignId ? (
            <CampaignBody {...props} identity={identity} dictionary={dictionary} campaignId={campaignId} />
          ) : (
            <Body {...props} identity={identity} dictionary={dictionary} campaignId={null} />
          )}
        </EditGate>
      )}
    </IdentityGate>
  );
}

export default withRules(CharacterWizard);
