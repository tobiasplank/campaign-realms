/**
 * CharacterWizard: creates or continues an end-to-end encrypted character
 * (plan section 9). Starting levels 1 to 20 (or the campaign's limit) with
 * subclass, class options and spells as sub-steps of the class.
 *
 * - Runs behind IdentityGate; all crypto happens in the browser.
 * - Drafts are saved automatically, at most once every 2 seconds
 *   (plan section 6.9). Only sections whose content changed are written.
 *   The character row is created with the first save; the URL then switches
 *   to the edit page, so a reload continues the draft.
 * - `card` is saved once the character has a name (the card parser requires
 *   one); the dashboard shows nameless drafts as "Unnamed draft".
 * - Completing requires `validateCharacterBuild` without errors or open
 *   points; the DM approval follows in phase 8.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import RekeyNotice from '../RekeyNotice';
import CharacterSheetView, { AbilityGrid, CombatStats } from '../CharacterSheetView';
import { createRulesLabels, type RulesLabels } from '../labels';
import {
  isClassOptionSlot,
  isClassSpellSlot,
  isSubclassSlot,
  StepBackground,
  StepClass,
  StepClassOptions,
  StepLanguages,
  StepSpecies,
  StepSpells,
  StepSubclass,
} from './StepContent';
import StepAbilities from './StepAbilities';
import { StepAlignment, StepDetails } from './StepDetails';
import { isSlotOpen } from './ChoiceSlots';
import type { CharacterDraft, StepProps } from './types';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import type { Identity } from '../../../lib/crypto/identity';
import type { CharacterRecord, WizardCampaign } from '../../../lib/characters/wire';
import { wizardRulesOptions } from '../../../lib/campaign/rules';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignPath } from '../../../lib/campaign/invites';
import { characterEditPath, characterPath } from '../../../lib/characters/paths';
import {
  assignSections,
  CharacterApiError,
  createCharacter,
  newSectionHandle,
  openOwnSection,
  saveSection,
  setCharacterStatus,
  type SectionHandle,
  type SectionValues,
} from '../../../lib/characters/client';
import { withCurrentRefs, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import { collectReferences, relinkFormerRefs } from '../../../lib/rules/srd521/references';
import CampaignRulesGate from '../CampaignRulesGate';
import StepParty, { type WizardParties } from './StepParty';
import { usePartyData } from '../../campaign/workspace/CampaignParties';
import { joinParty, partiesOf } from '../../../lib/campaign/parties';
import { queueToast } from '../../../lib/ui/toast';
import { resolveBuild, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import { deriveFromResolved } from '../../../lib/rules/srd521/derive';
import { isComplete, MAX_LEVEL, validateResolved } from '../../../lib/rules/srd521/validate';
import { createEmptyBuild } from '../../../lib/rules/srd521/index';
import { SECTION_VERSION, STORY_FIELDS, type StoryField } from '../../../lib/rules/srd521/parse';
import type { CharacterSectionName } from '../../../lib/crypto/characterSections';
import type { ChoiceSlot, Issue } from '../../../lib/rules/srd521/types';
import { focusTarget, slotAnchorId } from '../../../lib/ui/focusTarget';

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
}

const emptyStory = (): Record<StoryField, string> =>
  Object.fromEntries(STORY_FIELDS.map((field) => [field, ''])) as Record<StoryField, string>;

const emptyDraft = (): CharacterDraft => ({ build: createEmptyBuild(), notes: '', name: '', portrait: null, story: emptyStory(), references: {} });

/** Section values of a draft; `card` is null while the character has no name */
function toSections(draft: CharacterDraft, labels: RulesLabels, resolved: ResolvedBuild, content: RulesContent) {
  const name = draft.name.trim();
  const card: SectionValues['card'] | null = name
    ? {
        version: SECTION_VERSION,
        name,
        portrait: draft.portrait,
        classLabel: resolved.classEntry ? labels.text(resolved.classEntry.name) : '',
        speciesLabel: resolved.species ? labels.text(resolved.species.name) : '',
        level: draft.build.level,
      }
    : null;
  const sheet: SectionValues['sheet'] = { version: SECTION_VERSION, build: draft.build, notes: draft.notes };
  const references = collectReferences(draft.build, content, draft.references);
  if (Object.keys(references).length > 0) sheet.references = references;
  const hasStory = STORY_FIELDS.some((field) => draft.story[field].trim() !== '');
  const story: SectionValues['story'] | null = hasStory ? { version: SECTION_VERSION, fields: draft.story } : null;
  return { card, sheet, story };
}

type SaveState = { kind: 'idle' | 'pending' | 'saving' | 'saved' } | { kind: 'failed'; message: string };

interface Stored {
  id: string;
  publicId: string;
  keyVersion: number;
  handles: Partial<Record<CharacterSectionName, SectionHandle>>;
  /** JSON of the last saved value per section, to skip unchanged sections */
  saved: Partial<Record<CharacterSectionName, string>>;
}

function Editor({
  lang,
  identity,
  content,
  dictionary,
  initial,
  initialStored,
  campaign,
  cancelHref,
  parties,
}: {
  campaign: WizardCampaign | null;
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
  // Choices from a previous campaign that this campaign has a copy of: the
  // player decides whether to use it (plan section 7.9).
  const [notice, setNotice] = useState<WizardNotice | null>(() => {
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

  const stored = useRef<Stored | null>(initialStored);
  const latest = useRef(data);
  latest.current = data;
  const saving = useRef<Promise<void> | null>(null);
  const lastSaveAt = useRef(0);
  const blocked = useRef(false);

  const resolved = useMemo(() => resolveBuild(data.build, content), [data.build, content]);
  const sheet = useMemo(() => deriveFromResolved(resolved, content), [resolved, content]);
  // In a campaign the wizard applies its rules (plan section 6.5).
  const rulesOptions = useMemo(() => (campaign ? wizardRulesOptions(campaign.rules) : {}), [campaign]);
  const issues = useMemo(() => validateResolved(resolved, content, rulesOptions), [resolved, content, rulesOptions]);

  const savedSnapshot = useRef(JSON.stringify(initial));
  const dirty = JSON.stringify(data) !== savedSnapshot.current;

  /** Writes every changed section of the latest draft */
  const persist = useCallback(async () => {
    const draft = latest.current;
    const snapshot = JSON.stringify(draft);
    if (snapshot === savedSnapshot.current || blocked.current) return;
    if (!draft.build.class && !stored.current) return; // nothing worth saving yet
    setSaveState({ kind: 'saving' });
    try {
      if (!stored.current) {
        const created = await createCharacter();
        stored.current = { ...created, handles: {}, saved: {} };
        window.history.replaceState(window.history.state, '', characterEditPath(created.publicId) + window.location.search);
      }
      const target = stored.current;
      const sections = toSections(draft, labels, resolveBuild(draft.build, content), content);
      for (const section of ['sheet', 'card', 'story'] as const) {
        const value = sections[section];
        if (!value) continue;
        const json = JSON.stringify(value);
        if (target.saved[section] === json) continue;
        const handle = target.handles[section] ?? newSectionHandle(target.keyVersion);
        target.handles[section] = await saveSection(target.id, section, value as SectionValues[typeof section], handle, identity);
        target.saved[section] = json;
      }
      savedSnapshot.current = snapshot;
      setSaveState({ kind: JSON.stringify(latest.current) === snapshot ? 'saved' : 'pending' });
    } catch (err) {
      const message = err instanceof CharacterApiError ? err.message : dictionary.characters.errors.saveFailed;
      // A conflict means another tab wrote newer revisions; stop instead of overwriting.
      if (err instanceof CharacterApiError && err.status === 409) blocked.current = true;
      setSaveState({ kind: 'failed', message });
    } finally {
      lastSaveAt.current = Date.now();
    }
  }, [content, identity, labels, dictionary]);

  const runSave = useCallback(() => {
    if (saving.current) return saving.current;
    const run = persist().finally(() => (saving.current = null));
    saving.current = run;
    return run;
  }, [persist]);

  // Throttled autosave: at most one save every AUTOSAVE_INTERVAL_MS
  useEffect(() => {
    if (!dirty || blocked.current) return;
    setSaveState((state) => (state.kind === 'saving' ? state : { kind: 'pending' }));
    const wait = Math.max(AUTOSAVE_INTERVAL_MS - (Date.now() - lastSaveAt.current), 300);
    const timer = window.setTimeout(() => void runSave(), wait);
    return () => window.clearTimeout(timer);
  }, [data, dirty, runSave]);

  const update = (patch: Partial<CharacterDraft>) => {
    setNotice(null);
    setData((previous) => ({ ...previous, ...patch }));
  };

  const stepProps: StepProps = { data, update, content, resolved, labels, t, dictionary };

  const openSlots = (filter: (slot: ChoiceSlot) => boolean) =>
    resolved.slots.filter(filter).some((slot) => isSlotOpen(slot, resolved.picks));

  const classChildren: WizardStep<CharacterDraft>[] = [];
  if (resolved.slots.some(isSubclassSlot)) {
    classChildren.push({
      key: 'subclass',
      label: t.steps.subclass,
      validate: () => (openSlots(isSubclassSlot) ? t.validation.subclassRequired : null),
      render: () => <StepSubclass {...stepProps} />,
    });
  }
  if (resolved.slots.some(isClassOptionSlot)) {
    classChildren.push({
      key: 'class-options',
      label: t.steps.classOptions,
      validate: () => (openSlots(isClassOptionSlot) ? t.validation.choicesOpen : null),
      render: () => <StepClassOptions {...stepProps} />,
    });
  }
  if (resolved.slots.some(isClassSpellSlot)) {
    classChildren.push({
      key: 'spells',
      label: t.steps.spells,
      validate: () => (openSlots(isClassSpellSlot) ? t.validation.choicesOpen : null),
      render: () => <StepSpells {...stepProps} spellcasting={sheet.spellcasting} />,
    });
  }
  // Level and hit point problems block the class step with the engine's own message.
  const classIssue = issues.find(
    (issue) => issue.severity !== 'warning' && (issue.code.startsWith('level.') || issue.code.startsWith('hit-points.')),
  );
  const steps: WizardStep<CharacterDraft>[] = [
    ...(parties && parties.data.parties.length > 0
      ? [{ key: 'party', label: t.steps.party, render: () => <StepParty parties={parties} t={t.partyStep} labels={dictionary.parties} /> }]
      : []),
    {
      key: 'class',
      label: t.steps.class,
      validate: (draft) => (!draft.build.class ? t.validation.classRequired : classIssue ? labels.issue(classIssue) : null),
      children: classChildren,
      render: () => (
        <StepClass
          {...stepProps}
          maxLevel={rulesOptions.maxStartingLevel ?? MAX_LEVEL}
          campaignLimit={rulesOptions.maxStartingLevel !== undefined}
          allowRolledHitPoints={!campaign}
        />
      ),
    },
    {
      key: 'origin',
      label: t.steps.origin,
      validate: (draft) =>
        !draft.build.background
          ? t.validation.backgroundRequired
          : openSlots((slot) => slot.source === 'background')
            ? t.validation.choicesOpen
            : null,
      children: [
        {
          key: 'species',
          label: t.steps.species,
          validate: (draft) =>
            !draft.build.species
              ? t.validation.speciesRequired
              : openSlots((slot) => slot.source === 'species')
                ? t.validation.choicesOpen
                : null,
          render: () => <StepSpecies {...stepProps} />,
        },
        {
          key: 'languages',
          label: t.steps.languages,
          validate: () => (openSlots((slot) => slot.source === 'languages') ? t.validation.choicesOpen : null),
          render: () => <StepLanguages {...stepProps} />,
        },
      ],
      render: () => <StepBackground {...stepProps} />,
    },
    {
      key: 'abilities',
      label: t.steps.abilities,
      validate: () =>
        issues.some(
          (issue) => issue.severity !== 'warning' && (issue.code.startsWith('abilities.') || issue.code.startsWith('background-bonus.')),
        )
          ? t.validation.abilitiesRequired
          : null,
      render: () => <StepAbilities {...stepProps} methods={rulesOptions.abilityMethods} />,
    },
    { key: 'alignment', label: t.steps.alignment, render: () => <StepAlignment {...stepProps} /> },
    {
      key: 'details',
      label: t.steps.details,
      validate: (draft) => (draft.name.trim() ? null : t.validation.nameRequired),
      render: () => <StepDetails {...stepProps} />,
    },
    {
      key: 'summary',
      label: t.steps.summary,
      hideAside: true,
      validate: () => (isComplete(issues) ? null : t.validation.incomplete),
      render: ({ goTo }) => renderSummary(goTo),
    },
  ];

  /** Step and element where an issue is fixed (feedback 3.4). */
  const issueTarget = (issue: Issue): { step: string; selector: string | null } => {
    const path = issue.path ?? '';
    // The slot the path belongs to: exact id or the longest prefix.
    const slot = resolved.slots
      .filter((candidate) => path === candidate.id || path.startsWith(`${candidate.id}.`))
      .sort((a, b) => b.id.length - a.id.length)[0];
    if (slot) {
      const step = isSubclassSlot(slot)
        ? 'subclass'
        : isClassSpellSlot(slot)
          ? 'spells'
          : isClassOptionSlot(slot)
            ? 'class-options'
            : slot.source === 'background'
              ? 'origin'
              : slot.source === 'species'
                ? 'species'
                : slot.source === 'languages'
                  ? 'languages'
                  : 'class';
      return { step, selector: `#${slotAnchorId(slot.id)}` };
    }
    if (path.startsWith('abilities') || path.startsWith('backgroundBonus') || issue.code.startsWith('background-bonus.')) return { step: 'abilities', selector: null };
    if (path === 'background') return { step: 'origin', selector: null };
    if (path === 'species') return { step: 'species', selector: null };
    return { step: 'class', selector: null };
  };

  const stepLabels = new Map(steps.flatMap((step) => [step, ...(step.children ?? [])]).map((step) => [step.key, step.label]));

  function renderSummary(goTo: (key: string) => void) {
    const open = issues.filter((issue) => issue.severity !== 'warning');
    const warnings = issues.filter((issue) => issue.severity === 'warning');
    // One entry per message and place; the same problem in one slot counts once.
    const todos = [...new Map(open.map((issue) => {
      const target = issueTarget(issue);
      const message = labels.issue(issue);
      return [`${message}|${target.selector ?? target.step}`, { message, target }] as const;
    })).values()];
    return (
      <div className="space-y-6">
        <WizardStepHeader title={t.summaryStep.title} description={t.summaryStep.text} />
        {todos.length === 0 ? (
          <Alert tone="success">{t.summaryStep.ready}</Alert>
        ) : (
          <section className="rounded-xl border border-warning-line bg-warning-surface p-4 space-y-3" aria-labelledby="summary-issues">
            <div>
              <h3 id="summary-issues" className="flex items-center gap-2 text-sm font-semibold text-warning">
                <Icon name="warning" />
                {t.summaryStep.issuesTitle}
              </h3>
              <p className="text-xs text-fg-secondary mt-1">{t.summaryStep.issuesText}</p>
            </div>
            <ol className="space-y-2">
              {todos.map(({ message, target }) => (
                <li key={`${message}|${target.selector ?? target.step}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm text-fg">{message}</p>
                    <p className="text-2xs text-fg-muted">{formatMessage(t.summaryStep.inStep, { step: stepLabels.get(target.step) ?? target.step })}</p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      goTo(target.step);
                      if (target.selector) focusTarget(target.selector);
                    }}
                  >
                    <span>{t.summaryStep.fix}</span>
                    <Icon name="arrow-right" />
                  </Button>
                </li>
              ))}
            </ol>
          </section>
        )}
        {warnings.length > 0 && (
          <Alert tone="info">
            <span className="block font-semibold mb-1">{t.summaryStep.warningsTitle}</span>
            <ul className="list-disc pl-5 space-y-0.5">
              {[...new Set(warnings.map(labels.issue))].map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </Alert>
        )}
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

  const handleSubmit = async () => {
    setSubmitting(true);
    setNotice(null);
    try {
      await saving.current;
      await runSave();
      if (blocked.current || !stored.current) throw new CharacterApiError(409, dictionary.characters.errors.revisionConflict);
      if (JSON.stringify(latest.current) !== savedSnapshot.current) await runSave();
      await setCharacterStatus(stored.current.id, 'complete');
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

  const statusText =
    saveState.kind === 'failed'
      ? formatMessage(t.autosave.failed, { error: saveState.message })
      : t.autosave[saveState.kind === 'idle' && dirty ? 'pending' : saveState.kind];

  const aside = resolved.classEntry ? (
    <div className="space-y-4">
      <div>
        <span className="block font-serif font-bold text-heading truncate">{data.name || dictionary.characters.card.unnamed}</span>
        <span className="block text-2xs text-fg-muted">
          {[labels.text(resolved.species?.name), labels.text(resolved.classEntry.name), formatMessage(t.preview.level, { level: data.build.level })]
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

  return (
    <Wizard
      title={initialStored ? t.editTitle : t.createTitle}
      subtitle={campaign ? formatMessage(t.campaignContext.subtitle, { campaign: campaign.title }) : t.subtitle}
      icon="user-plus"
      steps={steps}
      data={data}
      onUpdate={update}
      labels={dictionary.wizard}
      submitLabel={t.submit}
      submittingLabel={t.submitting}
      isSubmitting={submitting}
      onSubmit={() => void handleSubmit()}
      cancelHref={cancelHref}
      isDirty={dirty && !submitting}
      notice={notice}
      aside={aside}
      navFooterNote={
        <p className={`flex items-center gap-1.5 text-2xs ${saveState.kind === 'failed' ? 'text-danger' : 'text-fg-muted'}`} aria-live="polite">
          <Icon name={saveState.kind === 'saving' ? 'loader' : saveState.kind === 'failed' ? 'alert-circle' : 'save'} className={saveState.kind === 'saving' ? 'animate-spin' : undefined} />
          {statusText}
        </p>
      }
    />
  );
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
  const draft = emptyDraft();
  const stored: Stored = { id: record.id, publicId: record.publicId, keyVersion: record.keyVersion, handles: {}, saved: {} };
  if (sheet.ok) {
    draft.build = sheet.value.build;
    draft.notes = sheet.value.notes;
    draft.references = sheet.value.references ?? {};
    stored.handles.sheet = sheet.handle;
    stored.saved.sheet = JSON.stringify(sheet.value);
  }
  if (card.ok) {
    draft.name = card.value.name;
    draft.portrait = card.value.portrait;
    stored.handles.card = card.handle;
    stored.saved.card = JSON.stringify(card.value);
  }
  if (story.ok) {
    draft.story = { ...emptyStory(), ...story.value.fields };
    stored.handles.story = story.handle;
    stored.saved.story = JSON.stringify(story.value);
  }
  return { draft, stored };
}

function Loader({
  identity,
  record,
  ...rest
}: Omit<Parameters<typeof Editor>[0], 'initial' | 'initialStored'> & { record: CharacterRecord | null }) {
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; draft: CharacterDraft; stored: Stored | null }>(
    record ? { kind: 'loading' } : { kind: 'ready', draft: emptyDraft(), stored: null },
  );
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
    // The content is fixed while the wizard is open
  }, [record, identity]);

  // Edits must not be saved with keys the former campaign still holds.
  if (record?.rekeyRequired) {
    return (
      <div className="max-w-xl mx-auto my-10">
        <RekeyNotice record={record} identity={identity} labels={rest.dictionary.characters.campaign} />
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
  return <Editor {...rest} identity={identity} initial={state.draft} initialStored={state.stored} />;
}

type BodyProps = Omit<CharacterWizardProps, 'userId'> & { identity: Identity; dictionary: TranslationDictionary };

/** In a campaign: parties first, so the options follow the chosen parties */
function CampaignBody({ campaignId, ...props }: BodyProps & { campaignId: string }) {
  const data = usePartyData(campaignId, props.identity, props.lang);
  const [chosen, setChosen] = useState<string[]>([]);
  const memberId = props.record?.campaignId === campaignId ? props.record.id : null;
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
}: BodyProps & { campaignId: string | null; partyIds?: readonly string[]; parties?: WizardParties }) {
  return (
    <CampaignRulesGate sources={sources} campaignId={campaignId} characterId={record?.id ?? null} partyIds={partyIds} identity={identity} dictionary={dictionary}>
      {(content) => (
        <Loader lang={lang} identity={identity} content={content} dictionary={dictionary} record={record} campaign={campaign} cancelHref={cancelHref} parties={parties} />
      )}
    </CampaignRulesGate>
  );
}

export default function CharacterWizard({ userId, ...props }: CharacterWizardProps) {
  const dictionary = getTranslations(props.lang);
  const campaignId = props.campaign?.id ?? props.record?.campaignId ?? null;
  return (
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) =>
        campaignId ? (
          <CampaignBody {...props} identity={identity} dictionary={dictionary} campaignId={campaignId} />
        ) : (
          <Body {...props} identity={identity} dictionary={dictionary} campaignId={null} />
        )
      }
    </IdentityGate>
  );
}
