/**
 * WizardStepHeader: title and description at the top of a wizard step.
 * Slot: optional actions on the right (e.g. "back to overview").
 */
import type { ReactNode } from 'react';

interface WizardStepHeaderProps {
  title: string;
  description?: string;
  badge?: ReactNode;
  children?: ReactNode;
}

export default function WizardStepHeader({ title, description, badge, children }: WizardStepHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 mb-5 border-b border-line-subtle">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Takes the focus when the step opens below the list of steps (Wizard.tsx) */}
          <h3 tabIndex={-1} data-step-title className="text-base font-serif font-bold text-heading">
            {title}
          </h3>
          {badge}
        </div>
        {description && <p className="text-xs text-fg-muted mt-1 max-w-2xl hyphens-auto break-words leading-relaxed">{description}</p>}
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </div>
  );
}
