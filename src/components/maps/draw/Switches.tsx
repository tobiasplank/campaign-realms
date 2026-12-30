/** What is on or off about a tool or a part, on one surface at the end of the panel (redesign, stage 8). */
import type { ReactNode } from 'react';

export default function Switches({ children }: { children: ReactNode }) {
  return <div className="realm-draw-switches realm-surface realm-list-rule">{children}</div>;
}
