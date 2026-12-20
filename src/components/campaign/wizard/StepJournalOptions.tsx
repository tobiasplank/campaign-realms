/**
 * Campaign wizard sub step of the modules step: options of the journal
 * module (who writes party entries, module_settings.journal; follow-up to
 * P8.3 of plan 20261219_plan_ui_feedback_round.md). Shown only while the
 * module is on.
 */
import SegmentedControl from '../../base/SegmentedControl';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { JOURNAL_AUTHOR_MODES } from '../../../lib/journal/entry';
import type { CampaignStepProps } from './types';

export default function StepJournalOptions({ data, update, t }: CampaignStepProps) {
  const o = t.modules.journalOptions;
  return (
    <div className="space-y-6">
      <WizardStepHeader title={o.title} description={o.intro} />
      <section className="space-y-2" aria-labelledby="journal-authors">
        <h3 id="journal-authors" className="text-sm font-semibold text-fg">
          {o.authors}
        </h3>
        <SegmentedControl
          options={JOURNAL_AUTHOR_MODES.map((value) => ({ value, label: o.authorModes[value] }))}
          value={data.journal.authors}
          onChange={(authors) => update({ journal: { authors } })}
          label={o.authors}
        />
        <p className="text-xs text-fg-muted">{o.authorHints[data.journal.authors]}</p>
      </section>
    </div>
  );
}
