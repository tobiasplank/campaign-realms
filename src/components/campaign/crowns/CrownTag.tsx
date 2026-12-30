/**
 * The crown of a campaign as it is shown in menus, dialogs, notices and
 * behind a name, where its word always stands beside it ([A11Y-3]; plan
 * 20261221_plan_next_stage/03_roles.md, section 3).
 */
import Icon from '../../base/Icon';
import '../../../styles/campaign.css';

export type CrownKind = 'gold' | 'silver';

/** Color classes for the crown symbol where a component takes an icon */
export const CROWN_CLASS: Record<CrownKind, string> = { gold: 'realm-crown', silver: 'realm-crown realm-crown--silver' };

export function CrownMark({ kind, className = '' }: { kind: CrownKind; className?: string }) {
  return <Icon name="crown" className={`${CROWN_CLASS[kind]} shrink-0 ${className}`} />;
}
