/**
 * Campaign wizard step: retention of chat and roll messages.
 */
import SegmentedControl from '../../base/SegmentedControl';
import Alert from '../../base/Alert';
import type { MessageRetention } from '../../../lib/campaign/messages';
import type { MessageRetentionMode } from '../../../types/database.types';
import type { CampaignStepProps, CampaignWizardText } from './types';

/** Offered choices; the database accepts 1 to 365 days and 1 to 10 sessions. */
const DAY_OPTIONS = [7, 30, 90, 180, 365] as const;
const SESSION_OPTIONS = [1, 2, 3, 5, 10] as const;

/** The offered choices plus the stored value, if it is none of them */
const withCurrent = (options: readonly number[], current: number) =>
  [...new Set([...options, current])].sort((a, b) => a - b);

interface RetentionSectionProps {
  title: string;
  description: string;
  retention: MessageRetention;
  onChange: (retention: MessageRetention) => void;
  t: CampaignWizardText;
}

/** Mode and value of one retention: days, sessions or unlimited */
function RetentionSection({ title, description, retention, onChange, t }: RetentionSectionProps) {
  const r = t.retention;
  const set = (patch: Partial<MessageRetention>) => onChange({ ...retention, ...patch });
  const hint = retention.mode === 'days' ? r.modeDaysHint : retention.mode === 'sessions' ? r.modeSessionsHint : r.modeUnlimitedHint;

  return (
    <section className="space-y-5">
      <div>
        <h4 className="text-sm font-serif font-bold text-heading">{title}</h4>
        <p className="text-xs text-fg-muted mt-1 max-w-2xl leading-relaxed">{description}</p>
      </div>

      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium text-fg">{r.modeLabel}</legend>
        <SegmentedControl<MessageRetentionMode>
          label={`${title}: ${r.modeLabel}`}
          value={retention.mode}
          onChange={(mode) => set({ mode })}
          options={[
            { value: 'days', label: r.modeDays },
            { value: 'sessions', label: r.modeSessions },
            { value: 'unlimited', label: r.modeUnlimited },
          ]}
        />
        <p className="text-xs text-fg-muted">{hint}</p>
      </fieldset>

      {retention.mode === 'days' && (
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-fg">{r.daysLabel}</legend>
          <SegmentedControl<number>
            label={`${title}: ${r.daysLabel}`}
            value={retention.days}
            onChange={(days) => set({ days })}
            options={withCurrent(DAY_OPTIONS, retention.days).map((value) => ({ value, label: r.daysOption.replace('{count}', String(value)) }))}
          />
        </fieldset>
      )}
      {retention.mode === 'sessions' && (
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-fg">{r.sessionsLabel}</legend>
          <SegmentedControl<number>
            label={`${title}: ${r.sessionsLabel}`}
            value={retention.sessions}
            onChange={(sessions) => set({ sessions })}
            options={withCurrent(SESSION_OPTIONS, retention.sessions).map((value) => ({ value, label: String(value) }))}
          />
        </fieldset>
      )}
    </section>
  );
}

/**
 * Retention of chat & rolls (plan section 8.8) and of the campaign log
 * (plan 20261208), a section of the settings step. Both count toward the
 * campaign's storage quota.
 */
export default function StepMessages({ data, update, t }: CampaignStepProps) {
  const r = t.retention;
  return (
    <div className="space-y-8">
      <RetentionSection title={r.title} description={r.description} retention={data.retention} onChange={(retention) => update({ retention })} t={t} />
      <RetentionSection title={r.logTitle} description={r.logDescription} retention={data.logRetention} onChange={(logRetention) => update({ logRetention })} t={t} />
      <Alert tone="info">{r.limitNote}</Alert>
    </div>
  );
}
