/**
 * WizardStepHeader: the title of a wizard step, large upon the painting, with
 * one line about it. Beside it stands the wizard's search, below it what the
 * wizard has to say. Slot: actions or a picture on the right.
 */
import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';
import '../../../styles/wizard.css';

/**
 * What the wizard puts into the head of a step. The header takes the place
 * over while it is shown; without one the wizard shows both above the step.
 */
interface WizardHead {
  search: ReactNode;
  messages: ReactNode;
  /** Small beside the title, on narrow screens */
  picture?: ReactNode;
  /** A header stands on the page and shows them; the answer takes it back */
  claim: () => () => void;
}

export const WizardHeadContext = createContext<WizardHead | null>(null);

interface WizardStepHeaderProps {
  title: string;
  description?: string;
  badge?: ReactNode;
  children?: ReactNode;
}

export default function WizardStepHeader({ title, description, badge, children }: WizardStepHeaderProps) {
  const head = useContext(WizardHeadContext);
  const claim = head?.claim;
  useLayoutEffect(() => claim?.(), [claim]);

  return (
    <>
      <div className="realm-wizard-head">
        <div className="realm-wizard-head__words realm-on-picture">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {/* Takes the focus when a new step opens on narrow screens (Wizard.tsx) */}
            <h2 tabIndex={-1} data-step-title className="realm-wizard-head__title hyphens-auto">
              {title}
            </h2>
            {badge}
          </div>
          {description && <p className="mt-1 max-w-2xl hyphens-auto break-words text-sm text-fg">{description}</p>}
        </div>
        {head?.picture && (
          <div className="realm-wizard-head__picture" aria-hidden="true">
            {head.picture}
          </div>
        )}
        {children && <div className="shrink-0">{children}</div>}
        {head?.search}
      </div>
      {head?.messages}
    </>
  );
}
