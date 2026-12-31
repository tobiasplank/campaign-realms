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
import { later } from '../../base/Later';
import Toggle from '../../base/Toggle';
import { wizardSearch } from '../../base/wizard/WizardSearch';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import { saveFailure } from './saveFailure';
import CharacterSheetView from '../CharacterSheetView';
import { createRulesLabels, type RulesLabels } from '../labels';
import type { CharacterDraft, PlayerOnly, StepProps } from './types';
import { type Locale } from '../../../i18n';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/rollStream';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/identity';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { whenIdle } from '../../../lib/ui/whenIdle';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { Identity } from '../../../lib/crypto/identity';
import type { CharacterRecord, WizardCampaign } from '../../../lib/characters/wire';
import { toConformRules, wizardRulesOptions, toRulesOptions, type CampaignCharacterRules } from '../../../lib/campaign/rules';
import { reportSheetSave } from '../logReport';
import { showFailure } from '../../../lib/ui/toast';
import { parseContentRef } from '../../../lib/srd/content';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignPath } from '../../../lib/campaign/invites';
import { characterEditPath, characterPath } from '../../../lib/characters/paths';
import { assignSections, CharacterApiError, createCharacter, createCheckpoint, saveSectionWithLog, setCharacterStatus, type SectionValues, setCharacterReserve, deletePortrait } from '../../../lib/characters/client';
import { saveDraft, type StoredDraft } from '../../../lib/characters/ownSave';
import { replacedPictures } from '../../../lib/characters/replacedPictures';
import { withHeld, type RulesContent } from '../../../lib/rules/srd521/content';
import { collectReferences, relinkFormerRefs } from '../../../lib/rules/srd521/references';
import Alert from '../../base/Alert';
import { useAllowances } from '../useAllowances';
import type { WizardParties } from './StepParty';
import { BuildIssues, stepLabelsOf, useBuildSteps } from './buildSteps';
import SoFar, { DraftPicture } from './SoFar';
import OpenTasks, { leftTasks, openTask } from './WizardChecklist';
import { anchorOf, firstOpen } from '../../../lib/characters/wizardChecklist';
import { focusTarget } from '../../../lib/ui/focusTarget';
import { RollStreamProvider } from '../../play/RollStream';
import { joinParty } from '../../../lib/campaign/parties';
import { forgetDraftCampaign, rememberDraftCampaign } from '../../../lib/characters/draftCampaign';
import { queueToast } from '../../../lib/ui/toast';
import { opensNothingNew } from '../../../lib/characters/editing';
import { resolveBuild, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import { isComplete, validateCharacterBuild } from '../../../lib/rules/srd521/validate';
import { createEmptyBuild } from '../../../lib/rules/srd521/index';
import { isEmptyProfile, parseCharacterProfile, parseCharacterSheet, SECTION_VERSION, STORY_FIELDS, type StoryField } from '../../../lib/rules/srd521/parse';
import '../../../styles/sheet.css';

const StepDetails = later(() => import('./StepDetails'), { spinner: true });
// Only characters of a campaign have these steps, and an NPC never does
const StepParty = later(() => import('./StepParty'), { spinner: true });
const CampaignSharing = later(() => import('../CampaignSharing'), { spinner: true });

const AUTOSAVE_INTERVAL_MS = 2000;

/** Step the edit wizard reopens on after a reload (`?step=`) */
const STEP_PARAM = 'step';

const emptyStory = (): Record<StoryField, string> =>
  Object.fromEntries(STORY_FIELDS.map((field) => [field, ''])) as Record<StoryField, string>;

export const emptyDraft = (): CharacterDraft => ({ build: createEmptyBuild(), notes: '', name: '', portrait: null, story: emptyStory(), references: {} });

/** How a DM role's edit of a player's character, or of an NPC, differs from the owner's own */
export interface ForPlayer {
  playerOnly: PlayerOnly;
  /** One line beside the saved state: who takes the change over */
  hint: string;
  /** What the DM should know before editing */
  notice: string | null;
  /** Stores the draft for the player instead of the sections */
  save: (draft: CharacterDraft) => Promise<void>;
  doneHref: string;
  /** An NPC: its level is free, and one without class levels is stored only once they are complete */
  npc?: { title: string; subtitle: string; submitLabel: string; create: boolean };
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
        ...(draft.ai ? { ai: draft.ai } : {}),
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

type SaveState = { kind: 'idle' | 'pending' | 'saving' | 'saved' } | { kind: 'failed'; message: string; status: number };

export interface Stored extends StoredDraft {
  publicId: string;
}

/** True when the build names campaign content (class, background, species or any pick) */
function usesCampaignContent(build: CharacterBuild): boolean {
  const values = [build.class, build.background, build.species, ...Object.values(build.choices).flat()];
  return values.some((value) => typeof value === 'string' && parseContentRef(value)?.source === 'campaign');
}

export function Editor({
  lang,
  identity,
  content: offered,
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
  const hasSharing = Boolean(sharing);
  useEffect(
    () =>
      whenIdle(() => {
        StepDetails.preload();
        if (hasSharing) CampaignSharing.preload();
      }),
    [hasSharing],
  );
  // What the character had when it was opened can be chosen again, also after the campaign disabled it
  const content = useMemo(() => withHeld(offered, initial.build), [offered, initial.build]);
  const [data, setData] = useState<CharacterDraft>(initial);
  const { points: allowed, unknown: allowedUnknown } = useAllowances();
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
  const editing = finished !== null || (initialStored !== null && (levelLocked || forPlayer?.npc?.create === false));

  // In a campaign the wizard applies its rules (plan section 6.5).
  const rulesOptions = useMemo(() => (campaign ? wizardRulesOptions(campaign.rules) : {}), [campaign]);
  const update = (patch: Partial<CharacterDraft>) => {
    setNotice(null);
    setData((previous) => ({ ...previous, ...patch }));
  };
  const storedPortrait = useRef(initialStored ? (initial.portrait?.path ?? null) : null);
  const [pictures] = useState(() => replacedPictures((path) => void deletePortrait(path)));
  const build = useBuildSteps({ data, update, content, labels, dictionary, rulesOptions, levelLocked: levelLocked || (editing && !forPlayer?.npc), pictures, playerOnly: forPlayer?.playerOnly });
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
        stored.current = { ...created, handles: {}, saved: {}, from: {} };
        // The template only seeds a new character; the edit page doesn't need it.
        const search = new URLSearchParams(window.location.search);
        search.delete('premade');
        const query = search.toString();
        window.history.replaceState(window.history.state, '', characterEditPath(created.publicId) + (query ? `?${query}` : ''));
        noteCampaign();
      }
      const target = stored.current;
      const sections = await saveDraft(target, toSections(draft, labels, resolveBuild(draft.build, content), content), identity, editing, async (section, value, handle, previous) => {
        const saved = await saveSectionWithLog(target.id, section, value, handle, identity, !editing);
        // A character in a campaign: the log entry gets the changes and the rule check
        const rules = assignedRules ?? campaign?.rules;
        const after = section === 'sheet' ? parseCharacterSheet(value) : null;
        if (after && saved.logId && campaignId && rules) {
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
            allowed,
          });
        }
        return saved.handle;
      });
      if (sections.card) {
        storedPortrait.current = sections.card.portrait?.path ?? null;
        pictures.stored(storedPortrait.current);
      }
      savedSnapshot.current = snapshot;
      setSaveState({ kind: JSON.stringify(latest.current) === snapshot ? 'saved' : 'pending' });
    } catch (err) {
      const message = err instanceof CharacterApiError ? (err.status === 409 ? dictionary.characters.errors.revisionConflict : err.message) : dictionary.characters.errors.saveFailed;
      // A conflict means another tab wrote newer revisions; stop instead of overwriting.
      if (err instanceof CharacterApiError && err.status === 409) blocked.current = true;
      failure.current = new CharacterApiError(err instanceof CharacterApiError ? err.status : 500, message);
      setSaveState({ kind: 'failed', message, status: failure.current.status });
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

  // What could not be saved yet was taken back: nothing is left to save
  const waits = saveState.kind === 'failed' || saveState.kind === 'pending';
  useEffect(() => {
    if (dirty || !waits || blocked.current) return;
    failure.current = null;
    setSaveState({ kind: 'idle' });
  }, [dirty, waits]);

  // Throttled autosave of drafts: at most one save every AUTOSAVE_INTERVAL_MS
  useEffect(() => {
    if (editing || forPlayer || !dirty || blocked.current) return;
    setSaveState((state) => (state.kind === 'saving' ? state : { kind: 'pending' }));
    let timer = 0;
    let gone = false;
    const waitFor = () => Math.max(AUTOSAVE_INTERVAL_MS - (Date.now() - lastSaveAt.current), 300);
    const save = async () => {
      // A save on its way does not hold this change: it gets one of its own afterwards
      if (saving.current) {
        await saving.current;
        if (!gone) timer = window.setTimeout(() => void save(), waitFor());
      } else void runSave();
    };
    timer = window.setTimeout(() => void save(), waitFor());
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [data, dirty, runSave, editing, forPlayer]);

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
    // The alignment had a step of its own before it moved to the person
    return key ? { key: key === 'alignment' ? 'details' : key, nonce: 1 } : null;
  });
  // A link to one open choice names it behind `#`: point at it once, then forget it, or every later step would keep it
  useEffect(() => {
    const anchor = anchorOf(window.location.hash);
    if (!anchor) return;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    focusTarget(anchor);
  }, []);
  // The checklist opens steps from outside the step content (S5)
  const jump = useCallback((key: string) => setRequestedStep((previous) => ({ key, nonce: (previous?.nonce ?? 1) + 1 })), []);

  const stepOpen = (key: string) => build.checklist.some((item) => item.step === key && item.state === 'open');
  const stepSettled = (key: string) => !stepOpen(key) && build.checklist.some((item) => item.step === key);
  // The mark follows what is chosen, not the way: a circle while a task is open, also one that lets the player go on, a check once all are settled
  const marked = (step: WizardStep<CharacterDraft>): WizardStep<CharacterDraft> => ({ ...step, open: stepOpen(step.key), done: step.done || stepSettled(step.key), children: step.children?.map(marked) });
  const steps = ([
    ...(parties && parties.data.parties.length > 0
      ? [{ key: 'party', label: t.steps.party, noSearch: true, render: () => <StepParty parties={parties} t={t.partyStep} dictionary={dictionary} /> }]
      : []),
    build.classStep,
    build.originStep,
    build.abilitiesStep,
    {
      key: 'details',
      label: t.steps.details,
      group: t.groups.person,
      noSearch: true,
      validate: (draft) => (draft.name.trim() ? null : t.validation.nameRequired),
      render: () => <StepDetails {...stepProps} />,
      children: [
        ...(sharing
          ? [
              {
                key: 'sharing',
                // Asks for nothing: it doesn't keep its group open
                done: !stepOpen('details'),
                label: t.steps.sharing,
                noSearch: true,
                render: () => (
                  <div className="space-y-6">
                    <WizardStepHeader title={t.sharingStep.title} description={t.sharingStep.text} />
                    <CampaignSharing record={sharing.record} identity={identity} campaign={sharing.campaign} beforeChange={saveBeforeShare} dictionary={dictionary} />
                  </div>
                ),
              },
            ]
          : []),
      ],
    },
    {
      key: 'summary',
      label: t.steps.summary,
      noSearch: true,
      validate: () => (isComplete(issues) ? null : t.validation.incomplete),
      render: ({ goTo }) => renderSummary(goTo),
    },
  ] satisfies WizardStep<CharacterDraft>[]).map(marked);

  const stepLabels = stepLabelsOf(steps);

  function renderSummary(goTo: (key: string) => void) {
    return (
      <div className="space-y-6">
        <WizardStepHeader title={t.summaryStep.title} description={t.summaryStep.text} />
        <BuildIssues issues={issues} checklist={build.checklist} labels={labels} dictionary={dictionary} stepLabels={stepLabels} goTo={goTo} />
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

  const failed =
    saveState.kind === 'failed'
      ? saveFailure({
          message: formatMessage(t.autosave.failed, { error: saveState.message }),
          status: saveState.status,
          conflict: blocked.current,
          draft: !editing && !forPlayer,
          save: () => void runSave(),
          signIn: (onReturn) => {
            window.open(`/login?redirect=${encodeURIComponent('/dashboard')}`, '_blank', 'noopener');
            window.addEventListener('focus', onReturn, { once: true });
          },
          labels: t.autosave,
        })
      : null;

  const statusText =
    (editing || forPlayer) && shownKind !== 'saving'
        ? t.autosave[dirty ? 'editingChanged' : 'editing']
        : t.autosave[shownKind !== 'idle' ? shownKind : dirty ? 'pending' : initialStored ? 'saved' : 'idle'];

  const aside = (step: string) => (
    <SoFar data={data} resolved={resolved} sheet={sheet} labels={labels} dictionary={dictionary} npc={Boolean(forPlayer?.npc)} facts={step === 'summary'}>
      {step !== 'summary' && <OpenTasks items={build.checklist} stepLabels={stepLabels} labels={labels} dictionary={dictionary} goTo={jump} />}
    </SoFar>
  );

  return (
    <RollStreamProvider campaignId={campaignId} identity={identity} characterName={data.name.trim()} labels={dictionary.rollStream}>
    <Wizard
      title={forPlayer?.npc?.title ?? (initialStored ? t.editTitle : t.createTitle)}
      subject={initialStored && !forPlayer?.npc ? data.name.trim() || undefined : undefined}
      subtitle={forPlayer?.npc?.subtitle ?? (campaign ? formatMessage(t.campaignContext.subtitle, { campaign: campaign.title }) : t.subtitle)}
      status={statusText}
      failure={failed}
      steps={steps}
      data={data}
      onUpdate={update}
      labels={dictionary.wizard}
      submitLabel={editing ? dictionary.wizard.save : (forPlayer?.npc?.submitLabel ?? t.submit)}
      submittingLabel={editing || forPlayer ? dictionary.wizard.saving : t.submitting}
      saveAnytime={editing}
      requestedStep={requestedStep}
      search={wizardSearch(t.search)}
      isSubmitting={submitting}
      onSubmit={() => void handleSubmit()}
      cancelHref={cancelHref}
      isDirty={dirty && !submitting}
      onDiscard={discard}
      submitOpen={editing && mayStore}
      notice={notice}
      aside={aside}
      asidePlain
      headPicture={DraftPicture({ data, resolved, npc: Boolean(forPlayer?.npc) })}
      openCount={leftTasks(build.checklist, labels, dictionary).filter(({ state }) => state === 'open').length}
      contentTop={
        allowedUnknown &&
        issues.some(({ severity }) => severity === 'error') && (
          <Alert tone="warning" className="mb-4">
            {dictionary.characters.fixes.allowedUnknown}
          </Alert>
        )
      }
      onIncomplete={() => {
        const open = firstOpen(build.checklist);
        if (open) openTask(open, jump);
      }}
      navFooterNote={(campaign?.dm || forPlayer?.hint) && (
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
        {forPlayer?.hint && <p className="mb-1 text-2xs text-fg-muted">{forPlayer.hint}</p>}
        </>
      )}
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
    if (card.ai) draft.ai = card.ai;
  }
  if (story) {
    draft.story = { ...emptyStory(), ...story.fields };
    if (story.profile) draft.profile = story.profile;
  }
  return draft;
}
