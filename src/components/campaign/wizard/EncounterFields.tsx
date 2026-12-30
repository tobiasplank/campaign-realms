/**
 * Settings of the encounters module: reaction time, fight history
 * (module_settings.encounters; P8.3 of plan
 * 20261219_plan_ui_feedback_round.md) and the numbers of pursuits.
 */
import { later } from '../../base/Later';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import type { Locale } from '../../../i18n';
import { HISTORY_KEEP, REACTION_SECONDS } from '../../../lib/encounters/settings';
import { formatMessage } from '../../../lib/ui/format';
import type { CampaignFormProps } from './types';
import '../../../styles/campaign-setup.css';

const PursuitRulesFields = later(() => import('./PursuitRulesFields'), { spinner: true });

export default function EncounterFields({ data, update, lang, t }: CampaignFormProps & { lang: Locale }) {
  const o = t.modules.encounterOptions;
  return (
    <div className="space-y-8">
      <section className="space-y-2" aria-labelledby="encounter-reaction">
        <h3 id="encounter-reaction" className="realm-setup-heading">
          {o.reactionSeconds}
        </h3>
        <SegmentedControl
          className="realm-setup-segments"
          options={REACTION_SECONDS.map((value) => ({ value, label: value === 0 ? o.reactionOff : formatMessage(o.seconds, { count: value }) }))}
          value={data.encounters.reactionSeconds}
          onChange={(reactionSeconds) => update({ encounters: { ...data.encounters, reactionSeconds } })}
          label={o.reactionSeconds}
        />
        <p className="realm-setup-note">{o.reactionHint}</p>
      </section>
      <section className="space-y-2" aria-labelledby="encounter-history">
        <h3 id="encounter-history" className="realm-setup-heading">
          {o.history}
        </h3>
        <SelectField
          label={o.historyKeep}
          options={HISTORY_KEEP.map((value) => ({ value: String(value), label: value === 'all' ? o.historyAll : value === 0 ? o.historyNone : formatMessage(o.historyLast, { count: value }) }))}
          value={String(data.encounters.history)}
          onChange={(value) => {
            const history = HISTORY_KEEP.find((keep) => String(keep) === value);
            if (history !== undefined) update({ encounters: { ...data.encounters, history } });
          }}
        />
        <p className="realm-setup-note">{o.historyHint}</p>
      </section>
      {data.encounters.pursuit && <PursuitRulesFields lang={lang} rules={data.encounters.pursuit} onChange={(pursuit) => update({ encounters: { ...data.encounters, pursuit } })} />}
      <p className="realm-setup-note">{o.lootHint}</p>
    </div>
  );
}
