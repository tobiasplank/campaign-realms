/**
 * Who writes the entries of the party journal (module_settings.journal;
 * follow-up to P8.3 of plan 20261219_plan_ui_feedback_round.md).
 */
import { JOURNAL_AUTHOR_MODES } from '../../../lib/journal/entry';
import ChoiceList from './ChoiceList';
import type { CampaignFormProps } from './types';
import '../../../styles/campaign-setup.css';

export default function JournalFields({ data, update, t }: CampaignFormProps) {
  const o = t.modules.journalOptions;
  return (
    <div className="space-y-2">
      <p className="realm-field-label">{o.authors}</p>
      <ChoiceList
        label={o.authors}
        value={data.journal.authors}
        onChange={(authors) => update({ journal: { authors } })}
        options={JOURNAL_AUTHOR_MODES.map((value) => ({ value, label: o.authorModes[value], hint: o.authorHints[value] }))}
      />
      <p className="realm-setup-note">{o.intro}</p>
    </div>
  );
}
