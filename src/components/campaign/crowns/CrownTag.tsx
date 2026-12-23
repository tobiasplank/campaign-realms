/**
 * The crowns of a campaign as they are shown: the symbol alone (menus,
 * dialogs, notices) and the tag behind a name, which always carries its word
 * ([A11Y-3]; plan 20261221_plan_next_stage/03_roles.md, section 3).
 */
import Icon from '../../base/Icon';
import '../../../styles/campaign.css';

export type CrownKind = 'gold' | 'silver';

/** Color classes for the crown symbol where a component takes an icon */
export const CROWN_CLASS: Record<CrownKind, string> = { gold: 'realm-crown', silver: 'realm-crown realm-crown--silver' };

export function CrownMark({ kind, className = '' }: { kind: CrownKind; className?: string }) {
  return <Icon name="crown" className={`${CROWN_CLASS[kind]} shrink-0 ${className}`} />;
}

export default function CrownTag({ kind, label }: { kind: CrownKind; label: string }) {
  return (
    <span className="realm-crown realm-crown-tag" data-crown={kind}>
      <Icon name="crown" />
      {label}
    </span>
  );
}
