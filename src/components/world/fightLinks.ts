/**
 * Links that bring a person of the world register into a fight (questions 7
 * and 17), used by the world register and by shops. Apart from the pickers in
 * PersonLinks.tsx, so a page with only the link loads nothing of the
 * encounters (plan documentation/20261223_audit_2a_fixplan.md, S8).
 */
import { PARTICIPANT_LABEL_MAX } from '../../lib/encounters/participantLabel';
import { fightLabelTarget, storeHandoff } from '../../lib/ui/handoff';
import { fightParam, fighterOf, type WorldSecretPayload } from '../../lib/world/secret';

/** URL of the encounters page that brings the person into the fight; null when nothing is linked. Never carries the name (WP-03) */
export function fightHref(encountersHref: string | null, secret: Pick<WorldSecretPayload, 'npcId' | 'statBlock'> | null | undefined): string | null {
  const fighter = fighterOf(secret);
  if (!encountersHref || !fighter) return null;
  return `${encountersHref}?fight=${encodeURIComponent(fightParam(fighter))}`;
}

/** Hands the person's name to the encounters page in this tab (on click of the fight link) */
export function rememberFightLabel(secret: Pick<WorldSecretPayload, 'npcId' | 'statBlock'> | null | undefined, name: string): void {
  const fighter = fighterOf(secret);
  if (fighter) storeHandoff(fightLabelTarget(fightParam(fighter)), name, PARTICIPANT_LABEL_MAX);
}
