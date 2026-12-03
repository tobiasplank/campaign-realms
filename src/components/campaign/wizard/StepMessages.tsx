import SegmentedControl from '../../base/SegmentedControl';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import Alert from '../../base/Alert';
import type { MessageRetentionMode } from '../../../types/database.types';
import type { CampaignStepProps } from './types';

/** Offered choices; the database accepts 1 to 30 days and 1 to 10 sessions. */
const DAY_OPTIONS = [1, 3, 7, 14, 30] as const;
const SESSION_OPTIONS = [1, 2, 3, 5, 10] as const;

/** The offered choices plus the stored value, if it is none of them */
const withCurrent = (options: readonly number[], current: number) =>
  [...new Set([...options, current])].sort((a, b) => a - b);

/** Retention of chat, roll and handout messages (plan section 8.8) */
export default function StepMessages({ data, update, t }: CampaignStepProps) {
  const r = t.retention;
  const retention = data.retention;
  const set = (patch: Partial<typeof retention>) => update({ retention: { ...retention, ...patch } });

  return (
    <div className="space-y-6">
      <WizardStepHeader title={r.title} description={r.description} />

      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium text-fg">{r.modeLabel}</legend>
        <SegmentedControl<MessageRetentionMode>
          label={r.modeLabel}
          value={retention.mode}
          onChange={(mode) => set({ mode })}
          options={[
            { value: 'days', label: r.modeDays },
            { value: 'sessions', label: r.modeSessions },
          ]}
        />
        <p className="text-xs text-fg-muted">{retention.mode === 'days' ? r.modeDaysHint : r.modeSessionsHint}</p>
      </fieldset>

      {retention.mode === 'days' ? (
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-fg">{r.daysLabel}</legend>
          <SegmentedControl<number>
            label={r.daysLabel}
            value={retention.days}
            onChange={(days) => set({ days })}
            options={withCurrent(DAY_OPTIONS, retention.days).map((value) => ({ value, label: r.daysOption.replace('{count}', String(value)) }))}
          />
        </fieldset>
      ) : (
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-fg">{r.sessionsLabel}</legend>
          <SegmentedControl<number>
            label={r.sessionsLabel}
            value={retention.sessions}
            onChange={(sessions) => set({ sessions })}
            options={withCurrent(SESSION_OPTIONS, retention.sessions).map((value) => ({ value, label: String(value) }))}
          />
        </fieldset>
      )}

      <Alert tone="info">{r.limitNote}</Alert>
    </div>
  );
}
