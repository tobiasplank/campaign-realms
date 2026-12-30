/**
 * How long chat and rolls (plan section 8.8) and the campaign log (plan
 * 20261208) are kept. Both count toward the campaign's storage quota.
 */
import NumberStepper from '../../base/NumberStepper';
import SegmentedControl from '../../base/SegmentedControl';
import {
  MESSAGE_RETENTION_DAYS_MIN,
  MESSAGE_RETENTION_MAX_DAYS,
  MESSAGE_RETENTION_SESSIONS_MAX,
  MESSAGE_RETENTION_SESSIONS_MIN,
  type MessageRetention,
} from '../../../lib/campaign/messages';
import { formatMessage } from '../../../lib/ui/format';
import type { MessageRetentionMode } from '../../../types/database.types';
import SetupRow from './SetupRow';
import type { CampaignFormProps, CampaignWizardText } from './types';
import '../../../styles/campaign-setup.css';

/** "Chat and rolls: 3 sessions" */
export function retentionSummary(area: string, retention: MessageRetention, t: CampaignWizardText): string {
  const r = t.retention;
  if (retention.mode === 'days') return formatMessage(r.summaryDays, { area, count: retention.days });
  return retention.mode === 'sessions' ? formatMessage(r.summarySessions, { area, count: retention.sessions }) : formatMessage(r.summaryUnlimited, { area });
}

interface RetentionPartProps {
  title: string;
  description: string;
  retention: MessageRetention;
  onChange: (retention: MessageRetention) => void;
  t: CampaignWizardText;
}

/** Mode and value of one retention: days, sessions or unlimited */
function RetentionPart({ title, description, retention, onChange, t }: RetentionPartProps) {
  const r = t.retention;
  const set = (patch: Partial<MessageRetention>) => onChange({ ...retention, ...patch });
  const steps = (label: string) => ({ label: `${title}: ${label}`, decreaseLabel: formatMessage(r.less, { label }), increaseLabel: formatMessage(r.more, { label }), typeable: true });

  return (
    <section className="space-y-2" aria-label={title}>
      <h3 className="realm-setup-heading">{title}</h3>
      <SegmentedControl<MessageRetentionMode>
        className="realm-setup-segments"
        label={`${title}: ${r.modeLabel}`}
        value={retention.mode}
        onChange={(mode) => set({ mode })}
        options={[
          { value: 'days', label: r.modeDays },
          { value: 'sessions', label: r.modeSessions },
          { value: 'unlimited', label: r.modeUnlimited },
        ]}
      />
      {retention.mode === 'days' && (
        <div className="realm-surface realm-setup-rows">
          <SetupRow label={r.daysLabel} hint={formatMessage(r.daysRange, { min: MESSAGE_RETENTION_DAYS_MIN, max: MESSAGE_RETENTION_MAX_DAYS })}>
            <NumberStepper {...steps(r.daysLabel)} value={retention.days} min={MESSAGE_RETENTION_DAYS_MIN} max={MESSAGE_RETENTION_MAX_DAYS} onChange={(days) => set({ days })} />
          </SetupRow>
        </div>
      )}
      {retention.mode === 'sessions' && (
        <div className="realm-surface realm-setup-rows">
          <SetupRow label={r.sessionsLabel} hint={formatMessage(r.sessionsRange, { min: MESSAGE_RETENTION_SESSIONS_MIN, max: MESSAGE_RETENTION_SESSIONS_MAX })}>
            <NumberStepper {...steps(r.sessionsLabel)} value={retention.sessions} min={MESSAGE_RETENTION_SESSIONS_MIN} max={MESSAGE_RETENTION_SESSIONS_MAX} onChange={(sessions) => set({ sessions })} />
          </SetupRow>
        </div>
      )}
      <p className="realm-setup-note">
        {retention.mode === 'days' ? r.modeDaysHint : retention.mode === 'sessions' ? r.modeSessionsHint : r.modeUnlimitedHint} {description}
      </p>
    </section>
  );
}

export default function RetentionFields({ data, update, t }: CampaignFormProps) {
  const r = t.retention;
  return (
    <div className="space-y-6">
      <RetentionPart title={r.title} description={r.description} retention={data.retention} onChange={(retention) => update({ retention })} t={t} />
      <RetentionPart title={r.logTitle} description={r.logDescription} retention={data.logRetention} onChange={(logRetention) => update({ logRetention })} t={t} />
      <p className="realm-setup-note">{r.limitNote}</p>
    </div>
  );
}
