/**
 * What DM roles allow on a character's sheet although the check reports it:
 * content of kind `sheet_allowance`, one row per character under the
 * character's id. An allowance holds for exactly what stood on the sheet:
 * once the background, the increase or the choice changes, the point is
 * open again.
 */
import type { ResolvedBuild } from '../rules/srd521/choices';
import { slotOfPath, type Problem } from '../rules/srd521/problems';
import type { Issue } from '../rules/srd521/types';
import { ABILITIES } from '../srd/vocabulary';
import { isText, objectWith } from '../validate';

export const ALLOWANCES_MAX = 60;
const KEY_MAX = 300;
const PRINT_MAX = 4000;

export interface Allowance {
  /** The point: `code|path`, or the place alone for the increases of the background */
  key: string;
  /** What stood on the sheet when it was allowed */
  print: string;
}

export interface SheetAllowance {
  v: 1;
  points: Allowance[];
}

/**
 * A new shape needs a change entry with `minClient: true` ([SEC-12]): a page
 * that doesn't know it takes the row for damaged, and allowing a point there
 * would replace it.
 */
export function parseSheetAllowance(value: unknown): SheetAllowance | null {
  const body = objectWith(value, ['v', 'points']);
  if (!body || body.v !== 1 || !Array.isArray(body.points) || body.points.length > ALLOWANCES_MAX) return null;
  const points: Allowance[] = [];
  for (const item of body.points) {
    const point = objectWith(item, ['key', 'print']);
    if (!point || !isText(point.key, KEY_MAX) || !isText(point.print, PRINT_MAX) || points.some(({ key }) => key === point.key)) return null;
    points.push({ key: point.key, print: point.print });
  }
  return { v: 1, points };
}

const INCREASES = 'backgroundBonus';
/** Too high a level is one point, whether the check goes by the starting level or by what was earned */
const LEVELS: ReadonlySet<string> = new Set(['level.not-allowed', 'level.not-earned']);
/** A new revision of an entry is no other entry */
const withoutRevisions = (text: string): string => text.replace(/(campaign:[0-9a-f-]{36})@\d+/g, '$1');

/** A point with everything it is about, as the sheet stands now */
export function allowanceOf(issue: Issue, issues: readonly Issue[], resolved: ResolvedBuild): Allowance {
  const { build } = resolved;
  const path = issue.path ?? '';
  // The increases are one choice, whatever doesn't fit about them
  const together = issues.filter((other) => (other.path ?? '') === path && other.severity !== 'warning' && (path === INCREASES || other.code === issue.code));
  const tooHigh = LEVELS.has(issue.code);
  const reported = tooHigh ? [] : together.map(({ code, params }) => JSON.stringify([code, Object.entries(params ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))])).sort();
  const slot = slotOfPath(resolved.slots, path);
  const about =
    path === INCREASES
      ? [build.background, resolved.background?.data.abilityScores, ABILITIES.map((ability) => build.backgroundBonus[ability] ?? 0)]
      : slot
        ? [build.choices[slot.id] ?? []]
        : issue.code.startsWith('abilities.')
          ? [build.abilities]
          : issue.code.startsWith('hit-points.')
            ? [build.hitPoints, build.level]
            : path.startsWith('purchases')
              ? [build.purchases]
              : [build.level, build.class, build.multiclass];
  return {
    key: (path === INCREASES ? INCREASES : `${tooHigh ? 'level.not-earned' : issue.code}|${path}`).slice(0, KEY_MAX),
    print: withoutRevisions(JSON.stringify([reported, about])).slice(0, PRINT_MAX),
  };
}

const matches = (a: Allowance, b: Allowance) => a.key === b.key && a.print === b.print;

export const isAllowed = (issue: Issue, issues: readonly Issue[], resolved: ResolvedBuild, points: readonly Allowance[]): boolean => {
  if (points.length === 0) return false;
  const current = allowanceOf(issue, issues, resolved);
  return points.some((point) => matches(point, current));
};

/** The check without what a DM allowed, for views that only ask whether the sheet is in order */
export const withoutAllowed = (issues: readonly Issue[], resolved: ResolvedBuild, points: readonly Allowance[]): Issue[] =>
  issues.filter((issue) => issue.severity === 'warning' || !isAllowed(issue, issues, resolved, points));

/** Open points, and those a DM allowed as they stand */
export function splitProblems(problems: readonly Problem[], issues: readonly Issue[], resolved: ResolvedBuild, points: readonly Allowance[]): { open: Problem[]; allowed: Problem[] } {
  const allowed = problems.filter(({ issue }) => isAllowed(issue, issues, resolved, points));
  return { open: problems.filter((problem) => !allowed.includes(problem)), allowed };
}

/** The stored points with one allowed or no longer allowed */
export function withAllowance(points: readonly Allowance[], point: Allowance, on: boolean): Allowance[] {
  const others = points.filter(({ key }) => key !== point.key);
  // The oldest go first: what no longer matches the sheet has no effect anyway
  return on ? [...others.slice(-(ALLOWANCES_MAX - 1)), point] : others;
}
