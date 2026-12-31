/** A row on a surface: what it is, a line that explains it, and its control at the end */
import type { ReactNode } from 'react';
import '../../../styles/campaign-setup.css';

export default function SetupRow({ label, hint, below, children }: { label: string; hint?: string; /** Under the words, e.g. the way back to the default */ below?: ReactNode; children: ReactNode }) {
  return (
    <div className="realm-setup-row">
      <div className="realm-setup-row__words">
        <span className="realm-setup-label">{label}</span>
        {hint && <span className="realm-setup-hint">{hint}</span>}
        {below}
      </div>
      {children}
    </div>
  );
}
