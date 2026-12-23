/**
 * ConditionRing: an icon in a ring that shows the condition of an item
 * (item condition house rule): full in the theme color at the default stage,
 * with an extra ring in the gold accent above it, shrinking from yellow to
 * red below it, grey and striped when the item can't be used. The label (also
 * the tooltip) names the stage and says that it is a house rule. Styled by
 * .realm-cond-ring in global.css.
 */
import type { CSSProperties } from 'react';
import Icon from '../../base/Icon';
import type { IconName } from '../../../lib/icons/registry.generated';
import type { conditionLevel } from '../../../lib/items/conditions';
import '../../../styles/sheet.css';

export default function ConditionRing({ level, icon, label }: { level: ReturnType<typeof conditionLevel>; icon: IconName; label?: string }) {
  const kind = level?.kind ?? 'none';
  const fill = level ? Math.round(level.fraction * 100) : 100;
  // Worn down, the color runs from the theme color (full) over yellow (half) to red (nearly broken)
  const tone = kind === 'worn' ? fill : 100;
  return (
    <span className="realm-cond-ring" data-kind={kind} style={{ '--cond-fill': fill, '--need-level': tone } as CSSProperties} role={label ? 'img' : undefined} title={label} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className="realm-cond-ring__face">
        <Icon name={icon} />
      </span>
    </span>
  );
}
