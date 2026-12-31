/**
 * CampaignWizard: creates a campaign in five steps (redesign, stage 10 of plan
 * documentation/20261230_plan_redesign_foundation.md). Its settings show the
 * same parts on a page of their own (../settings/CampaignSettings.tsx).
 */
import { useEffect, useMemo, useState } from 'react';
import Button from '../../base/Button';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/imageUpload';
import '../../../i18n/parts/campaignWizard';
import { artUrl, bannerPresetOf } from '../../../lib/art';
import { campaignPath } from '../../../lib/campaign/invites';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { saveCampaign, validateCampaignBasics } from '../../../lib/campaign/wizard';
import type { Identity } from '../../../lib/crypto/identity';
import { queueToast } from '../../../lib/ui/toast';
import CampaignHeadPicture from '../workspace/CampaignHeadPicture';
import BasicFields from './BasicFields';
import CampaignPreviewCard from './CampaignPreviewCard';
import EncounterFields from './EncounterFields';
import JournalFields from './JournalFields';
import ModuleRows from './ModuleRows';
import RetentionFields from './RetentionFields';
import RuleFolds from './RuleFolds';
import StepSummary from './StepSummary';
import { draftBanner, parseDraft, toInitialData, toPayload } from './form';
import { cropCentre } from '../../../lib/images/campaignCrops';
import type { CampaignFormData, CampaignPictureValue } from './types';
import '../../../styles/campaign-setup.css';

interface CampaignWizardProps {
  lang: Locale;
  /** Where Cancel leads */
  cancelHref: string;
  /** Unlocked identity: the new campaign's keys are created with it */
  identity: Identity;
  /** localStorage key of the draft, scoped to the user */
  draftKey: string;
}

/** The chosen picture stands behind the head of the page; without one the page keeps its own */
function ChosenPicture({ value: { url, crops } }: { value: CampaignPictureValue }) {
  if (!url) return null;
  const banner = bannerPresetOf(url);
  return (
    <div data-chosen-picture>
      <CampaignHeadPicture cover={banner ? null : url} banner={banner} at={crops && cropCentre(crops)} />
    </div>
  );
}

export default function CampaignWizard({ lang, cancelHref, identity, draftKey }: CampaignWizardProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignWizard;

  const [initial] = useState(() => toInitialData(lang));
  // The draft stays in this browser, so leaving loses nothing (feedback 2.1).
  const [data, setData] = useState<CampaignFormData>(() => {
    try {
      return parseDraft(window.localStorage.getItem(draftKey), initial) ?? initial;
    } catch {
      return initial;
    }
  });
  // Without a choice the campaign gets this one, so the preview shows what it will be, also in a draft taken up again
  const [given] = useState(() => {
    try {
      return draftBanner(window.localStorage.getItem(draftKey));
    } catch {
      return draftBanner(null);
    }
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  // Set after saving, so the draft isn't written again
  const [isLeaving, setIsLeaving] = useState(false);

  const changed = JSON.stringify(data) !== JSON.stringify(initial);
  useEffect(() => {
    if (isLeaving) return;
    try {
      if (changed) window.localStorage.setItem(draftKey, JSON.stringify({ ...data, given }));
      else window.localStorage.removeItem(draftKey);
    } catch (err) {
      console.error('[campaign] Storing the draft failed:', err);
    }
  }, [draftKey, data, given, changed, isLeaving]);

  const update = (patch: Partial<CampaignFormData>) => {
    setNotice(null);
    setData((prev) => ({ ...prev, ...patch }));
  };

  const encountersOn = Boolean(data.modules.encounters);
  const journalOn = Boolean(data.modules.journal);
  const steps = useMemo<WizardStep<CampaignFormData>[]>(() => {
    // Settings of single modules, only while the module is on
    const children: WizardStep<CampaignFormData>[] = [
      ...(encountersOn
        ? [
            {
              key: 'module-encounters',
              label: t.steps.moduleEncounters,
              render: ({ data, update }) => (
                <>
                  <WizardStepHeader title={t.modules.encounterOptions.title} description={t.steps.modules} />
                  <EncounterFields data={data} update={update} lang={lang} t={t} />
                </>
              ),
            } satisfies WizardStep<CampaignFormData>,
          ]
        : []),
      ...(journalOn
        ? [
            {
              key: 'module-journal',
              label: t.steps.moduleJournal,
              render: ({ data, update }) => (
                <>
                  <WizardStepHeader title={t.modules.journalOptions.title} description={t.steps.modules} />
                  <JournalFields data={data} update={update} t={t} />
                </>
              ),
            } satisfies WizardStep<CampaignFormData>,
          ]
        : []),
    ];
    return [
      {
        key: 'general',
        label: t.steps.general,
        validate: (data) => validateCampaignBasics(data, t.validation),
        render: ({ data, update }) => (
          <>
            <WizardStepHeader title={t.steps.general} description={t.intros.general} />
            <BasicFields data={data} update={update} t={t} labels={dictionary.imageUpload} closeLabel={dictionary.wizard.close} />
          </>
        ),
      },
      {
        key: 'modules',
        label: t.steps.modules,
        children: children.length > 0 ? children : undefined,
        render: ({ data, update, goTo }) => (
          <>
            <WizardStepHeader title={t.steps.modules} description={t.intros.modules} />
            <p className="realm-setup-note mb-4">{t.modules.hint}</p>
            <ModuleRows data={data} update={update} t={t} onSetUp={(module) => goTo(`module-${module}`)} />
          </>
        ),
      },
      {
        key: 'rules',
        label: t.steps.rules,
        render: ({ data, update }) => (
          <>
            <WizardStepHeader title={t.steps.rules} description={t.intros.rules} />
            <div className="space-y-4">
              <p className="realm-setup-note">{t.rules.hint}</p>
              <RuleFolds data={data} update={update} t={t} short />
              <p className="realm-setup-note">{t.rules.again}</p>
            </div>
          </>
        ),
      },
      {
        key: 'keep',
        label: t.steps.keep,
        render: ({ data, update }) => (
          <>
            <WizardStepHeader title={t.steps.keep} description={t.intros.keep} />
            <RetentionFields data={data} update={update} t={t} />
          </>
        ),
      },
      {
        key: 'summary',
        label: t.steps.summary,
        render: ({ data, goTo }) => (
          <>
            <WizardStepHeader title={data.title.trim() || t.summary.untitledCampaign} description={t.intros.summary} />
            <StepSummary data={data} t={t} goTo={goTo} />
          </>
        ),
      },
    ];
  }, [t, dictionary, lang, encountersOn, journalOn]);

  const handleSubmit = async () => {
    setIsSubmitting(true);
    setNotice(null);

    const result = await saveCampaign('create', toPayload(data.thumbnail.url ? data : { ...data, thumbnail: { url: artUrl(given), crops: {} } }));
    if (!result.ok) {
      setNotice({ tone: 'danger', message: result.error || t.notifications.genericError, action: { label: t.actions.retry, onClick: () => void handleSubmit() } });
      setIsSubmitting(false);
      return;
    }

    // A new campaign gets its campaign and DM keys right away. If that fails,
    // the workspace creates them on the owner's next visit.
    if (result.campaignId) {
      await ensureCampaignKeys(result.campaignId, identity).catch((err) => console.error('[campaign] Creating keys failed:', err));
    }

    queueToast(t.notifications.createSuccess);
    setIsLeaving(true);
    window.localStorage.removeItem(draftKey);
    window.location.assign(result.publicId ? campaignPath(result.publicId) : '/dashboard');
  };

  const draftNote = (
    <div className="space-y-1">
      <p className="realm-setup-note">{t.draftNote}</p>
      {changed && (
        <Button
          variant="danger"
          size="sm"
          onClick={() => {
            setNotice(null);
            setData(initial);
          }}
        >
          {t.actions.discardDraft}
        </Button>
      )}
    </div>
  );

  return (
    <>
      <ChosenPicture value={data.thumbnail} />
      <Wizard
        title={t.createTitle}
        steps={steps}
        data={data}
        onUpdate={update}
        labels={dictionary.wizard}
        submitLabel={t.actions.create}
        submittingLabel={t.actions.creating}
        isSubmitting={isSubmitting}
        onSubmit={() => void handleSubmit()}
        cancelHref={cancelHref}
        isDirty={false}
        notice={notice}
        aside={<CampaignPreviewCard data={data} t={t} given={given} />}
        asideTitle={t.summary.preview}
        navFooterNote={draftNote}
      />
    </>
  );
}
