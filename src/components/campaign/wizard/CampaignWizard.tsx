/**
 * CampaignWizard: create a campaign or edit its settings.
 * Describes its steps as data for the shared Wizard (src/components/base/wizard).
 */
import { later } from '../../base/Later';
import { CAMPAIGN_IMAGE_USES, parseImageCrops } from '../../../lib/images/crop';
import { useEffect, useMemo, useState } from 'react';
import Button from '../../base/Button';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import type { WizardStep } from '../../base/wizard/types';
import StepBasicInfo from './StepBasicInfo';
import StepModules from './StepModules';
import StepEncounterOptions from './StepEncounterOptions';
import StepJournalOptions from './StepJournalOptions';
import StepSummary from './StepSummary';
import StepDeletion from './StepDeletion';
import StepStorage from './StepStorage';
import StepSettings from './StepSettings';
import StepCrowns from './StepCrowns';
import CampaignPreviewCard from './CampaignPreviewCard';
import AssistantSettings from '../assistant/AssistantSettings';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaignWizard';
import { campaignPath } from '../../../lib/campaign/invites';
import { DEFAULT_CAMPAIGN_MODULES, parseModulesInput } from '../../../lib/campaign/modules';
import { saveCampaign, validateCampaignBasics } from '../../../lib/campaign/wizard';
import { DEFAULT_LOG_RETENTION, DEFAULT_MESSAGE_RETENTION, parseMessageRetention } from '../../../lib/campaign/messages';
import { countsAtOnce, DEFAULT_CHARACTER_RULES, parseCharacterRulesInput } from '../../../lib/campaign/rules';
import { DEFAULT_APPROVAL_MODE, parseApprovalMode } from '../../../lib/campaign/approvalMode';
import { parseUnitChoice } from '../../../lib/campaign/units';
import { DEFAULT_ENCOUNTER_OPTIONS, parseEncounterOptionsInput } from '../../../lib/encounters/settings';
import { DEFAULT_JOURNAL_AUTHOR_MODE, parseJournalSettingsInput } from '../../../lib/journal/entry';
import { isObject } from '../../../lib/validate';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import type { CampaignWizardFormData, CampaignWizardProps } from './types';
import { queueToast } from '../../../lib/ui/toast';

// Loaded when they are shown (fix plan S8)
const ConditionEditor = later(() => import('../conditions/ConditionEditor'), { spinner: true });
const OpenProposalsNote = later(() => import('./OpenProposalsNote'));
const CurrencyEditor = later(() => import('../currency/CurrencyEditor'), { spinner: true });

type Data = CampaignWizardFormData;


function toInitialData(lang: string, initial?: Partial<Data>): Data {
  return {
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    // A new campaign starts with the creator's language (feedback 2.1).
    languages: initial?.languages?.length ? initial.languages : [lang],
    thumbnail: initial?.thumbnail ?? { url: '', stats: null },
    modules: initial?.modules ?? { ...DEFAULT_CAMPAIGN_MODULES },
    retention: initial?.retention ?? { ...DEFAULT_MESSAGE_RETENTION },
    logRetention: initial?.logRetention ?? { ...DEFAULT_LOG_RETENTION },
    rules: initial?.rules ?? { ...DEFAULT_CHARACTER_RULES, abilityMethods: [...DEFAULT_CHARACTER_RULES.abilityMethods] },
    units: initial?.units ?? 'language',
    spellsAfterRest: initial?.spellsAfterRest ?? false,
    approval: initial?.approval ?? DEFAULT_APPROVAL_MODE,
    encounters: initial?.encounters ?? { ...DEFAULT_ENCOUNTER_OPTIONS },
    journal: initial?.journal ?? { authors: DEFAULT_JOURNAL_AUTHOR_MODE },
  };
}

/**
 * Reads a create draft from localStorage. Each part goes through the same
 * parser as the API (modules, retention, rules), so a stale or edited draft
 * falls back to the defaults part by part instead of breaking the wizard.
 */
function readDraft(key: string | undefined, defaults: Data): Data | null {
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const draft: unknown = JSON.parse(raw);
    if (!isObject(draft)) return null;
    const { title, description, languages, thumbnail } = draft;
    const thumbnailUrl = isObject(thumbnail) && typeof thumbnail.url === 'string' ? thumbnail.url : null;
    return {
      ...defaults,
      ...(typeof title === 'string' ? { title } : {}),
      ...(typeof description === 'string' ? { description } : {}),
      ...(Array.isArray(languages) && languages.every((value): value is string => typeof value === 'string') ? { languages } : {}),
      ...(thumbnailUrl !== null && isObject(thumbnail) ? { thumbnail: { url: thumbnailUrl, stats: null, crops: parseImageCrops(thumbnail.crops, CAMPAIGN_IMAGE_USES) } } : {}),
      modules: parseModulesInput(draft.modules, defaults.modules) ?? defaults.modules,
      retention: parseMessageRetention(draft.retention) ?? defaults.retention,
      logRetention: parseMessageRetention(draft.logRetention) ?? defaults.logRetention,
      rules: parseCharacterRulesInput(draft.rules) ?? defaults.rules,
      units: parseUnitChoice(draft.units) ?? defaults.units,
      spellsAfterRest: typeof draft.spellsAfterRest === 'boolean' ? draft.spellsAfterRest : defaults.spellsAfterRest,
      approval: parseApprovalMode(draft.approval) ?? defaults.approval,
      encounters: parseEncounterOptionsInput(draft.encounters) ?? defaults.encounters,
      journal: parseJournalSettingsInput(draft.journal) ?? defaults.journal,
    };
  } catch {
    return null;
  }
}

export default function CampaignWizard({
  mode,
  lang,
  campaignId,
  publicId,
  initialData,
  canDelete = false,
  cancelHref,
  storage,
  crowns,
  identity,
  draftKey,
  userId,
  assistantMembers,
  newParts = [],
}: CampaignWizardProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignWizard;

  const [initial] = useState(() => toInitialData(lang, initialData));
  // Create mode keeps a draft in this browser, so leaving loses nothing (feedback 2.1).
  const draftStorage = mode === 'create' ? draftKey : undefined;
  const [data, setData] = useState<Data>(() => readDraft(draftStorage, initial) ?? initial);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  // Set after saving or deleting, so the unsaved-changes guard lets the redirect through.
  const [isLeaving, setIsLeaving] = useState(false);

  const changed = JSON.stringify(data) !== JSON.stringify(initial);
  // Only settings mode can lose work: a create draft is stored locally.
  const isDirty = !isLeaving && changed && !draftStorage;

  useEffect(() => {
    if (!draftStorage || isLeaving) return;
    try {
      if (changed) window.localStorage.setItem(draftStorage, JSON.stringify(data));
      else window.localStorage.removeItem(draftStorage);
    } catch (err) {
      console.error('[campaign] Storing the draft failed:', err);
    }
  }, [draftStorage, data, changed, isLeaving]);

  const discardDraft = () => {
    setNotice(null);
    setData(initial);
  };

  const update = (patch: Partial<Data>) => {
    setNotice(null);
    setData((prev) => ({ ...prev, ...patch }));
  };

  const encountersOn = Boolean(data.modules.encounters);
  const journalOn = Boolean(data.modules.journal);
  const steps = useMemo<WizardStep<Data>[]>(() => {
    const moduleSteps: WizardStep<Data>[] = [];
    if (encountersOn) {
      moduleSteps.push({
        key: 'module-encounters',
        label: t.steps.moduleEncounters,
        render: ({ data, update }) => <StepEncounterOptions data={data} update={update} lang={lang} t={t} />,
      });
    }
    if (journalOn) {
      moduleSteps.push({
        key: 'module-journal',
        label: t.steps.moduleJournal,
        render: ({ data, update }) => <StepJournalOptions data={data} update={update} t={t} />,
      });
    }
    const list: WizardStep<Data>[] = [
      {
        key: 'basic',
        label: t.steps.basicInfo,
        validate: (data) => validateCampaignBasics(data, t.validation),
        render: ({ data, update }) => (
          <StepBasicInfo data={data} update={update} t={t} imageLabels={dictionary.imageUpload} campaignId={campaignId} />
        ),
      },
      {
        key: 'modules',
        label: t.steps.modules,
        render: ({ data, update }) => <StepModules data={data} update={update} t={t} newParts={newParts} />,
        // Options of single modules, only while the module is on
        children: moduleSteps.length ? moduleSteps : undefined,
      },
      {
        key: 'rules',
        label: t.steps.settings,
        render: ({ data, update }) => (
          <StepSettings
            data={data}
            update={update}
            t={t}
            // Proposals wait only where a DM role answered them so far
            playerEntryNote={mode === 'settings' && campaignId && userId && !countsAtOnce(initial.rules, { kind: 'xp' }) ? <OpenProposalsNote campaignId={campaignId} userId={userId} t={t} /> : undefined}
          />
        ),
      },
      {
        key: 'summary',
        label: t.steps.summary,
        hideAside: true,
        render: ({ data }) => <StepSummary data={data} mode={mode} t={t} />,
      },
    ];

    if (mode === 'settings' && campaignId && userId) {
      list.push({
        key: 'currencies',
        label: t.steps.currencies,
        icon: 'coins',
        hideAside: true,
        hideFooterActions: true,
        render: () => <CurrencyEditor campaignId={campaignId} userId={userId} lang={lang} />,
      });
      list.push({
        key: 'assistant',
        label: t.steps.assistant,
        icon: 'brain',
        hideAside: true,
        hideFooterActions: true,
        render: () => <AssistantSettings lang={lang} userId={userId} campaignId={campaignId} members={assistantMembers ?? []} />,
      });
      list.push({
        key: 'item-conditions',
        label: t.steps.itemConditions,
        badge: t.steps.houseRule,
        icon: 'wrench',
        hideAside: true,
        hideFooterActions: true,
        render: () => <ConditionEditor campaignId={campaignId} userId={userId} lang={lang} />,
      });
    }

    if (mode === 'settings' && storage) {
      list.push({
        key: 'storage',
        label: t.steps.storage,
        placement: 'footer',
        icon: 'hard-drive',
        hideAside: true,
        hideFooterActions: true,
        render: () => <StepStorage storage={storage} lang={lang} t={t} />,
      });
    }

    if (mode === 'settings' && crowns && campaignId && userId) {
      list.push({
        key: 'crowns',
        label: t.steps.crowns,
        placement: 'footer',
        icon: 'crown',
        hideAside: true,
        hideFooterActions: true,
        render: () => (
          <StepCrowns
            campaignId={campaignId}
            userId={userId}
            crowns={crowns}
            dictionary={dictionary}
            onPassed={() => setIsLeaving(true)}
            redirectHref={publicId ? campaignPath(publicId) : '/dashboard'}
          />
        ),
      });
    }

    if (mode === 'settings' && canDelete && campaignId) {
      list.push({
        key: 'deletion',
        label: t.steps.deletion,
        placement: 'footer',
        tone: 'danger',
        icon: 'trash',
        hideAside: true,
        hideFooterActions: true,
        render: () => (
          <StepDeletion
            campaignId={campaignId}
            campaignTitle={initial.title}
            t={t}
            onDeleted={() => setIsLeaving(true)}
          />
        ),
      });
    }

    return list;
  }, [mode, canDelete, campaignId, publicId, initial.title, initial.rules, t, dictionary, storage, crowns, lang, userId, encountersOn, journalOn, assistantMembers, newParts]);

  const handleSubmit = async () => {
    setIsSubmitting(true);
    setNotice(null);

    const result = await saveCampaign(
      mode,
      {
        title: data.title.trim(),
        description: data.description.trim() || null,
        languages: data.languages,
        thumbnail_url: data.thumbnail.url || null,
        thumbnail_crops: data.thumbnail.url ? parseImageCrops(data.thumbnail.crops, CAMPAIGN_IMAGE_USES) : {},
        modules: data.modules,
        message_retention: data.retention,
        log_retention: data.logRetention,
        character_rules: data.rules,
        units: data.units,
        spells_after_rest: data.spellsAfterRest,
        approval: data.approval,
        encounters: data.encounters,
        journal: data.journal,
      },
      campaignId
    );

    if (!result.ok) {
      setNotice({ tone: 'danger', message: result.error || t.notifications.genericError });
      setIsSubmitting(false);
      return;
    }

    // A new campaign gets its campaign and DM keys right away. If that fails,
    // the workspace creates them on the owner's next visit.
    if (mode === 'create' && identity && result.campaignId) {
      await ensureCampaignKeys(result.campaignId, identity).catch((err) => console.error('[campaign] Creating keys failed:', err));
    }

    queueToast(mode === 'create' ? t.notifications.createSuccess : t.notifications.updateSuccess);
    setIsLeaving(true);
    if (draftStorage) window.localStorage.removeItem(draftStorage);
    const targetPublicId = result.publicId ?? publicId;
    window.location.assign(targetPublicId ? campaignPath(targetPublicId) : '/dashboard');
  };

  return (
    <Wizard
      title={mode === 'create' ? t.createTitle : t.settingsTitle}
      subtitle={mode === 'create' ? t.createSubtitle : t.settingsSubtitle}
      icon={mode === 'create' ? 'plus' : 'settings'}
      steps={steps}
      data={data}
      onUpdate={update}
      labels={dictionary.wizard}
      submitLabel={mode === 'create' ? t.actions.create : t.actions.save}
      submittingLabel={mode === 'create' ? t.actions.creating : t.actions.saving}
      isSubmitting={isSubmitting}
      onSubmit={handleSubmit}
      saveAnytime={mode === 'settings'}
      cancelHref={cancelHref}
      isDirty={isDirty}
      notice={notice}
      aside={<CampaignPreviewCard data={data} mode={mode} t={t} compact />}
      navFooterNote={
        mode === 'create' ? (
          <span className="space-y-2 block">
            <span className="block">{t.draftNote}</span>
            {changed && (
              <Button variant="ghost" size="sm" icon="rotate-ccw" onClick={discardDraft}>
                {t.actions.discardDraft}
              </Button>
            )}
          </span>
        ) : undefined
      }
    />
  );
}
