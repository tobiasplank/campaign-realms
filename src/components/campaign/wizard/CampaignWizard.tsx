/**
 * CampaignWizard: create a campaign or edit its settings.
 * Describes its steps as data for the shared Wizard (src/components/base/wizard).
 */
import { CAMPAIGN_IMAGE_USES, parseImageCrops } from '../../../lib/images/crop';
import { useEffect, useMemo, useState } from 'react';
import Button from '../../base/Button';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import type { WizardStep } from '../../base/wizard/types';
import StepBasicInfo from './StepBasicInfo';
import StepModules from './StepModules';
import StepModuleConfig from './StepModuleConfig';
import StepSummary from './StepSummary';
import StepDeletion from './StepDeletion';
import StepStorage from './StepStorage';
import StepSettings from './StepSettings';
import StepTransfer from './StepTransfer';
import CurrencyEditor from '../currency/CurrencyEditor';
import CampaignPreviewCard from './CampaignPreviewCard';
import { getTranslations } from '../../../i18n';
import { campaignPath } from '../../../lib/campaign/invites';
import { CAMPAIGN_MODULES, DEFAULT_CAMPAIGN_MODULES } from '../../../lib/campaign/modules';
import { saveCampaign, validateCampaignBasics } from '../../../lib/campaign/wizard';
import { DEFAULT_LOG_RETENTION, DEFAULT_MESSAGE_RETENTION } from '../../../lib/campaign/messages';
import { DEFAULT_CHARACTER_RULES } from '../../../lib/campaign/rules';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import type { CampaignWizardFormData, CampaignWizardProps } from './types';
import { queueToast } from '../../../lib/ui/toast';

type Data = CampaignWizardFormData;

const moduleStepKey = (id: string) => `module:${id}`;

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
  };
}

/**
 * Reads a create draft from localStorage. Only the shape is checked here;
 * the API validates everything again on submit.
 */
function readDraft(key: string | undefined, defaults: Data): Data | null {
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const draft = parsed as Partial<Data>;
    return {
      ...defaults,
      ...(typeof draft.title === 'string' ? { title: draft.title } : {}),
      ...(typeof draft.description === 'string' ? { description: draft.description } : {}),
      ...(Array.isArray(draft.languages) && draft.languages.every((value) => typeof value === 'string') ? { languages: draft.languages } : {}),
      ...(draft.thumbnail && typeof draft.thumbnail.url === 'string' ? { thumbnail: draft.thumbnail } : {}),
      ...(draft.modules && typeof draft.modules === 'object' ? { modules: { ...defaults.modules, ...draft.modules } } : {}),
      ...(draft.retention && typeof draft.retention === 'object' ? { retention: { ...defaults.retention, ...draft.retention } } : {}),
      ...(draft.logRetention && typeof draft.logRetention === 'object' ? { logRetention: { ...defaults.logRetention, ...draft.logRetention } } : {}),
      ...(draft.rules && typeof draft.rules === 'object' ? { rules: { ...defaults.rules, ...draft.rules } } : {}),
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
  transferCandidates,
  identity,
  draftKey,
  userId,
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

  const steps = useMemo<WizardStep<Data>[]>(() => {
    const moduleSteps: WizardStep<Data>[] = CAMPAIGN_MODULES.filter(({ id }) => data.modules[id]).map(({ id }) => ({
      key: moduleStepKey(id),
      label: t.modules[id].name,
      render: ({ data, update, goTo }) => (
        <StepModuleConfig moduleKey={id} data={data} update={update} t={t} onBackToModules={() => goTo('modules')} />
      ),
    }));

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
        children: moduleSteps,
        render: ({ data, update, goTo }) => (
          <StepModules data={data} update={update} t={t} onConfigureModule={(id) => goTo(moduleStepKey(id))} />
        ),
      },
      {
        key: 'rules',
        label: t.steps.settings,
        render: ({ data, update }) => <StepSettings data={data} update={update} t={t} />,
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

    if (mode === 'settings' && transferCandidates && campaignId) {
      list.push({
        key: 'transfer',
        label: t.steps.transfer,
        placement: 'footer',
        icon: 'crown',
        hideAside: true,
        hideFooterActions: true,
        render: () => (
          <StepTransfer
            campaignId={campaignId}
            candidates={transferCandidates}
            roleNames={dictionary.roles}
            t={t}
            onTransferred={() => setIsLeaving(true)}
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
    // Only the set of active modules changes the step list.
  }, [data.modules, mode, canDelete, campaignId, publicId, initial.title, t, dictionary.imageUpload, dictionary.roles, storage, transferCandidates, lang, userId]);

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
