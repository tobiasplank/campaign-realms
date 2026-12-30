/** The condition of an item as a painted stroke below its picture (redesign, stage 6). */
import type { CSSProperties } from 'react';
import type { conditionLevel } from '../../../lib/items/conditions';
import '../../../styles/sheet.css';

export type WearLevel = NonNullable<ReturnType<typeof conditionLevel>>;

export default function WearStroke({ level }: { level: WearLevel }) {
  const share = Math.round(level.fraction * 100);
  return <span className="realm-weapon-card__wear" data-kind={level.kind} style={{ '--cond-fill': `${share}%`, '--need-level': level.kind === 'worn' ? share : 100 } as CSSProperties} aria-hidden="true" />;
}
