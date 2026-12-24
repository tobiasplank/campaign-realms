/**
 * Campaign wizard sub step of the modules step: options of the encounters
 * module (reaction time and fight history in module_settings.encounters;
 * P8.3 of plan 20261219_plan_ui_feedback_round.md). Shown only while the
 * module is on.
 */
import { later } from '../../base/Later';
import SegmentedControl from '../../base/SegmentedControl';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { Locale } from '../../../i18n';
import { HISTORY_KEEP, REACTION_SECONDS } from '../../../lib/encounters/settings';
import { formatMessage } from '../../../lib/ui/format';
import type { CampaignStepProps } from './types';

/**
 * Only in development until the pursuit on the distance track can be played
 * (plan 20261221_plan_next_stage/05, phase 4): online the numbers would do nothing yet
 */
const PURSUIT_RULES_SHOWN = import.meta.env.DEV;

const PursuitRulesFields = later(() => import('./PursuitRulesFields'), { spinner: true });

export default function StepEncounterOptions({ data, update, lang, t }: CampaignStepProps & { lang: Locale }) {
  const o = t.modules.encounterOptions;
  return (
    <div className="space-y-6">
      <WizardStepHeader title={o.title} description={o.lootHint} />
      <section className="space-y-2" aria-labelledby="encounter-reaction">
        <h3 id="encounter-reaction" className="text-sm font-semibold text-fg">
          {o.reactionSeconds}
        </h3>
        <SegmentedControl
          options={REACTION_SECONDS.map((value) => ({ value, label: value === 0 ? o.reactionOff : formatMessage(o.seconds, { count: value }) }))}
          value={data.encounters.reactionSeconds}
          onChange={(reactionSeconds) => update({ encounters: { ...data.encounters, reactionSeconds } })}
          label={o.reactionSeconds}
        />
        <p className="text-xs text-fg-muted">{o.reactionHint}</p>
      </section>
      <section className="space-y-2" aria-labelledby="encounter-history">
        <h3 id="encounter-history" className="text-sm font-semibold text-fg">
          {o.history}
        </h3>
        <SegmentedControl
          options={HISTORY_KEEP.map((value) => ({ value, label: value === 'all' ? o.historyAll : value === 0 ? o.historyNone : formatMessage(o.historyLast, { count: value }) }))}
          value={data.encounters.history}
          onChange={(history) => update({ encounters: { ...data.encounters, history } })}
          label={o.history}
        />
        <p className="text-xs text-fg-muted">{o.historyHint}</p>
      </section>
      {PURSUIT_RULES_SHOWN && data.encounters.pursuit && <PursuitRulesFields lang={lang} rules={data.encounters.pursuit} onChange={(pursuit) => update({ encounters: { ...data.encounters, pursuit } })} />}
    </div>
  );
}
