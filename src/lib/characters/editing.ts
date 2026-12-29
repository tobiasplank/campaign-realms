/**
 * Editing a complete character: what the wizard may store. Nothing is stored
 * before the player saves, so leaving gives every change up.
 */
import type { Issue } from '../rules/srd521/types';

const placeOf = (issue: Issue): string => `${issue.code}|${issue.path}`;
const open = (issues: readonly Issue[]) => issues.filter((issue) => issue.severity !== 'warning');

/**
 * Whether an edited build leaves no point open that the stored one didn't
 * have. A character whose campaign content changed can still get a new name;
 * a changed class with open choices is not stored.
 */
export function opensNothingNew(stored: readonly Issue[], edited: readonly Issue[]): boolean {
  const known = new Set(open(stored).map(placeOf));
  return open(edited).every((issue) => known.has(placeOf(issue)));
}
