/**
 * MeterRow: React counterpart of MeterRow.astro (labelled progress bar).
 * `valueLabel` replaces the default "current / total (percent%)" text,
 * e.g. for formatted byte sizes.
 */
import Icon, { type IconName } from './Icon';

interface MeterRowProps {
  label: string;
  current: number;
  total: number;
  icon?: IconName;
  tone?: 'brand' | 'gold';
  valueLabel?: string;
}

export default function MeterRow({ label, current, total, icon, tone = 'brand', valueLabel }: MeterRowProps) {
  const percent = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between gap-3 text-xs">
        <span className="font-medium text-fg-secondary flex items-center gap-1.5">
          {icon && <Icon name={icon} className="text-fg-muted" />}
          <span>{label}</span>
        </span>
        <span className="text-fg-muted font-mono">{valueLabel ?? `${current} / ${total} (${percent}%)`}</span>
      </div>
      <div
        className="w-full bg-surface-sunken rounded-full h-2 overflow-hidden"
        role="meter"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div className={`h-2 rounded-full transition-all ${tone === 'gold' ? 'bg-gold' : 'bg-brand'}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
