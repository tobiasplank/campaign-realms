/**
 * Problems of a character sheet in its campaign (plan section 7.11): the
 * open issues of the rules check, sorted by dependency. A later stage often
 * depends on an earlier one (subclass on class, spells on class and
 * feats), so fixing the first problem re-evaluates the rest.
 */
import type { ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import { preparedSpellSlots } from './restChoices.ts';
import { isClassSpellSlotId, isSubclassSlotId } from './multiclass.ts';
import type { ChoiceSlot, Issue } from './types.ts';

export const PROBLEM_STAGES = ['class', 'subclass', 'origin', 'features', 'spells', 'other'] as const;
export type ProblemStage = (typeof PROBLEM_STAGES)[number];

export interface Problem {
  stage: ProblemStage;
  issue: Issue;
  /** The choice slot the issue belongs to, if any */
  slotId: string | null;
}

/** The slot a path belongs to: exact id or the longest prefix */
export function slotOfPath(slots: readonly ChoiceSlot[], path: string): ChoiceSlot | null {
  return slots.filter((slot) => path === slot.id || path.startsWith(`${slot.id}.`)).sort((a, b) => b.id.length - a.id.length)[0] ?? null;
}

function stageOf(issue: Issue, slot: ChoiceSlot | null): ProblemStage {
  const path = issue.path ?? '';
  if (slot) {
    if (isSubclassSlotId(slot.id)) return 'subclass';
    if (slot.kind === 'spell' || slot.kind === 'spellbook' || slot.kind === 'spellbook-copy' || isClassSpellSlotId(slot.id)) return 'spells';
    if (slot.kind === 'item') return 'spells';
    if (slot.source === 'background' || slot.source === 'species' || slot.source === 'languages') return slot.kind === 'feat' ? 'features' : 'origin';
    return 'features';
  }
  if (path === 'class' || path === 'level' || path.startsWith('multiclass') || issue.code.startsWith('level.') || issue.code.startsWith('hit-points.')) return 'class';
  if (path === 'background' || path === 'species') return 'origin';
  if (/^(?:class|mc\.[a-z0-9-]+)\.spell(?:s|book)/.test(path) || path.startsWith('purchases')) return 'spells';
  return 'other';
}

/**
 * Whether one of the keys (`code|path`, as proposals name their points)
 * means this problem. The increases of the background are one choice,
 * whatever does not fit about them.
 */
export function isAsked(problem: Problem, keys: Iterable<string>): boolean {
  const { code, path = '' } = problem.issue;
  return [...keys].some((key) => key === `${code}|${path}` || (path === 'backgroundBonus' && key.endsWith(`|${path}`)));
}

/** Free places among prepared spells ask for nothing: the spellbook shows them */
const FREE_PLACES: ReadonlySet<string> = new Set(['choice.incomplete', 'choice.not-enough-options']);
const isFreePlace = (issue: Issue, prepared: ReadonlySet<string>) => FREE_PLACES.has(issue.code) && prepared.has(issue.path);

/** The check for the wizards: a free place among prepared spells is a hint there and keeps nobody from saving */
export function freePlacesAsHints(issues: readonly Issue[], resolved: ResolvedBuild, content: RulesContent): Issue[] {
  const prepared = preparedSpellSlots(resolved, content);
  return issues.map((issue) => (isFreePlace(issue, prepared) ? { ...issue, severity: 'warning' } : issue));
}

/** Every open issue: errors and incomplete choices, without free places among prepared spells */
export function openIssues(resolved: ResolvedBuild, issues: readonly Issue[], content: RulesContent): Issue[] {
  const prepared = preparedSpellSlots(resolved, content);
  return issues.filter((issue) => issue.severity !== 'warning' && !isFreePlace(issue, prepared));
}

/** The open issues, one per place and code, in dependency order */
export function characterProblems(resolved: ResolvedBuild, issues: readonly Issue[], content: RulesContent): Problem[] {
  const seen = new Set<string>();
  const problems: Problem[] = [];
  for (const issue of openIssues(resolved, issues, content)) {
    // The increases of the background are one choice, whatever does not fit about them
    const key = issue.path === 'backgroundBonus' ? issue.path : `${issue.code}|${issue.path ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const slot = slotOfPath(resolved.slots, issue.path ?? '');
    problems.push({ stage: stageOf(issue, slot), issue, slotId: slot?.id ?? null });
  }
  const order = new Map(PROBLEM_STAGES.map((stage, index) => [stage, index]));
  return problems.sort((a, b) => (order.get(a.stage) ?? 0) - (order.get(b.stage) ?? 0));
}
