/**
 * A sheet of parchment upon the page (redesign, plan
 * documentation/20261230_plan_redesign_foundation.md): only for papers and for
 * what waits for the member ("Needs you"). Inside it the light colors hold in
 * every theme and mode, and actions are red like the wax of its seal.
 */
import type { ReactNode } from 'react';
import '../../styles/parchment.css';

export default function Parchment({ seal = false, className, children }: { /** Closed with wax at its corner */ seal?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={className ? `realm-parchment ${className}` : 'realm-parchment'}>
      <div className="realm-parchment__sheet">{children}</div>
      {seal && <span className="realm-parchment__seal" aria-hidden="true" />}
    </div>
  );
}
