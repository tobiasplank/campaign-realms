/**
 * Last step of creating a campaign: what was chosen, each with the way back
 * to it.
 */
import { bannerPresetOf } from '../../../lib/art';
import { formatMessage } from '../../../lib/ui/format';
import { languageNames } from './BasicFields';
import { modulesSummary } from './ModuleRows';
import { retentionSummary } from './RetentionFields';
import { ruleSummaries } from './RuleFolds';
import SetupRow from './SetupRow';
import type { CampaignFormProps } from './types';
import '../../../styles/campaign-setup.css';

export default function StepSummary({ data, t, goTo }: Omit<CampaignFormProps, 'update'> & { goTo: (step: string) => void }) {
  const preset = bannerPresetOf(data.thumbnail.url);
  const picture = preset ? t.fields.bannerPresetNames[preset] : data.thumbnail.url ? t.summary.ownPicture : null;
  const rules = ruleSummaries(data, t);
  const rows = [
    { step: 'general', label: t.steps.general, text: [languageNames(data.languages, t), ...(picture ? [formatMessage(t.summary.picture, { name: picture })] : [])].join(', ') },
    { step: 'modules', label: t.steps.modules, text: modulesSummary(data.modules, t, true) },
    { step: 'rules', label: t.steps.rules, text: [rules.create, rules.advancement].join(', ') },
    { step: 'keep', label: t.steps.keep, text: [retentionSummary(t.retention.title, data.retention, t), retentionSummary(t.retention.logTitle, data.logRetention, t)].join(', ') },
  ];
  return (
    <div className="space-y-4">
      {data.description.trim() && <p className="max-w-2xl whitespace-pre-line break-words font-serif text-lg text-fg">{data.description.trim()}</p>}
      <div className="realm-surface realm-setup-rows">
        {rows.map(({ step, label, text }) => (
          <SetupRow key={step} label={label} hint={text}>
            <button type="button" className="realm-details-link" aria-label={formatMessage(t.summary.changeStep, { step: label })} onClick={() => goTo(step)}>
              {t.summary.change}
            </button>
          </SetupRow>
        ))}
      </div>
      <p className="realm-setup-note">{t.summary.later}</p>
    </div>
  );
}
