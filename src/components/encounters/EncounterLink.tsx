/**
 * The link of a playable sheet to the campaign's fights (`useEncounterLink`)
 * as a part that shows nothing, so a sheet starts without the fight's rules
 * and loads them on its own right after (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8).
 */
import { useEffect } from 'react';
import { useEncounterLink, type EncounterLinkInput } from './useEncounterLink';

interface EncounterLinkProps extends EncounterLinkInput {
  /** Whether the character fights in the running encounter; null while nobody knows */
  onFighting: (fighting: boolean | null) => void;
}

export default function EncounterLink({ onFighting, ...input }: EncounterLinkProps) {
  const fighting = useEncounterLink(input);
  useEffect(() => {
    onFighting(fighting);
  }, [fighting, onFighting]);
  useEffect(() => () => onFighting(false), [onFighting]);
  return null;
}
