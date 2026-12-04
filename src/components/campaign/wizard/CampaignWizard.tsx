/**
 * CampaignWizard: create a campaign or edit its settings.
 * Describes its steps as data for the shared Wizard (src/components/base/wizard).
 */
import { useMemo, useState } from 'react';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import type { WizardStep } from '../../base/wizard/types';
import StepBasicInfo from './StepBasicInfo';
import StepModules from './StepModules';
import StepModuleConfig from './StepModuleConfig';
import StepSummary from './StepSummary';
import StepDeletion from './StepDeletion';
import StepMessages from './StepMessages';
import StepStorage from './StepStorage';
import StepRules from './StepRules';
import StepTransfer from './StepTransfer';
import CampaignPreviewCard from './CampaignPreviewCard';
import { getTranslations } from '../../../i18n';
import { campaignPath } from '../../../lib/campaign/invites';
import { CAMPAIGN_MODULES, DEFAULT_CAMPAIGN_MODULES } from '../../../lib/campaign/modules';
import { saveCampaign, validateCampaignBasics } from '../../../lib/campaign/wizard';
import { DEFAULT_MESSAGE_RETENTION } from '../../../lib/campaign/messages';
import { DEFAULT_CHARACTER_RULES, LOCAL_ABILITY_METHODS } from '../../../lib/campaign/rules';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import type { CampaignWizardFormData, CampaignWizardProps } from './types';
import { queueToast } from '../../../lib/ui/toast';

type Data = CampaignWizardFormData;

const moduleStepKey = (id: string) => `module:${id}`;

function toInitialData(initial?: Partial<Data>): Data {
  return {
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    languages: initial?.languages?.length ? initial.languages : ['de', 'en'],
    thumbnail: initial?.thumbnail ?? { url: '', stats: null },
    modules: initial?.modules ?? { ...DEFAULT_CAMPAIGN_MODULES },
    retention: initial?.retention ?? { ...DEFAULT_MESSAGE_RETENTION },
    rules: initial?.rules ?? { ...DEFAULT_CHARACTER_RULES, abilityMethods: [...DEFAULT_CHARACTER_RULES.abilityMethods] },
  };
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
}: CampaignWizardProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignWizard;

  const [initial] = useState(() => toInitialData(initialData));
  const [data, setData] = useState<Data>(initial);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  // Set after saving or deleting, so the unsaved-changes guard lets the redirect through.
  const [isLeaving, setIsLeaving] = useState(false);

  const isDirty = !isLeaving && JSON.stringify(data) !== JSON.stringify(initial);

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
        key: 'messages',
        label: t.steps.messages,
        render: ({ data, update }) => <StepMessages data={data} update={update} t={t} />,
      },
      {
        key: 'rules',
        label: t.steps.rules,
        // Rolling in the dice stream isn't available in the character wizard yet.
        validate: (data) =>
          data.rules.abilityMethods.some((method) => LOCAL_ABILITY_METHODS.includes(method)) ? null : t.validation.rulesNeedLocalMethod,
        render: ({ data, update }) => <StepRules data={data} update={update} t={t} />,
      },
      {
        key: 'summary',
        label: t.steps.summary,
        hideAside: true,
        render: ({ data }) => <StepSummary data={data} mode={mode} t={t} />,
      },
    ];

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
  }, [data.modules, mode, canDelete, campaignId, publicId, initial.title, t, dictionary.imageUpload, dictionary.roles, storage, transferCandidates, lang]);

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
        modules: data.modules,
        message_retention: data.retention,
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
      navFooterNote={mode === 'create' ? t.draftNote : undefined}
    />
  );
}
