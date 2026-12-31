/**
 * The character wizard's checklist (plan 20261215_plan_session_one_feedback.md,
 * S5): every step's tasks with their state, and where each open point of the
 * rules engine is fixed. Pure: built from the resolved build and the
 * engine's issues, never a second validation (`[ARCH-2]`).
 */
import { isClassSpellSlotId, isSubclassSlotId } from '../rules/srd521/multiclass';
import { maxPicksOf, type ResolvedBuild } from '../rules/srd521/choices';
import { startingIncreases } from '../rules/srd521/abilities';
import type { ChoiceSlot, Issue } from '../rules/srd521/types';

/** Wizard steps the checklist names (without a key prefix) */
export type ChecklistStep = 'class' | 'subclass' | 'class-options' | 'spells' | 'origin' | 'species' | 'languages' | 'abilities' | 'details';

/** Anchors of fields that are not choice slots */
export const ABILITY_METHOD_ANCHOR = 'ability-method';
export const BACKGROUND_INCREASES_ANCHOR = 'background-increases';

export function slotAnchorId(slotId: string): string {
  return `choice-${slotId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export const isSubclassSlot = (slot: ChoiceSlot) => isSubclassSlotId(slot.id);
export const isClassSpellSlot = (slot: ChoiceSlot) => isClassSpellSlotId(slot.id);
/** Slots with their own wizard steps; the class options step shows the rest */
export const isClassOptionSlot = (slot: ChoiceSlot) => slot.source === 'class' && !isSubclassSlot(slot) && !isClassSpellSlot(slot);

/** A slot still needs picks (as many as it allows, at most as many as there are options) */
export const isSlotOpen = (slot: ChoiceSlot, picks: ReadonlyMap<string, readonly string[]>): boolean => {
  if (slot.options === null) return false;
  const available = slot.options.reduce((sum, value) => sum + maxPicksOf(slot, value), 0);
  return (picks.get(slot.id)?.length ?? 0) < Math.min(slot.count, available);
};

export function slotStep(slot: ChoiceSlot): ChecklistStep {
  if (isSubclassSlot(slot)) return 'subclass';
  if (isClassSpellSlot(slot)) return 'spells';
  if (isClassOptionSlot(slot)) return 'class-options';
  if (slot.source === 'background') return 'origin';
  if (slot.source === 'species') return 'species';
  if (slot.source === 'languages') return 'languages';
  return 'class';
}

/** The slot an issue path belongs to: exact id or the longest prefix */
const slotOf = (slots: readonly ChoiceSlot[], path: string): ChoiceSlot | undefined =>
  slots.filter((candidate) => path === candidate.id || path.startsWith(`${candidate.id}.`)).sort((a, b) => b.id.length - a.id.length)[0];

const isIncreases = (issue: Issue) => issue.path.startsWith('backgroundBonus') || issue.code.startsWith('background-bonus.');
const isAbilities = (issue: Issue) => issue.path.startsWith('abilities') || issue.code.startsWith('abilities.');
const isClassLevel = (issue: Issue) => issue.code.startsWith('level.') || issue.code.startsWith('hit-points.') || issue.code.startsWith('multiclass.');

/** Step and element where an issue is fixed (feedback 3.4, S5) */
export function issueTarget(issue: Issue, resolved: ResolvedBuild): { step: ChecklistStep; selector: string | null } {
  const path = issue.path ?? '';
  const slot = slotOf(resolved.slots, path);
  if (slot) return { step: slotStep(slot), selector: `#${slotAnchorId(slot.id)}` };
  if (isIncreases(issue)) return { step: 'abilities', selector: `#${BACKGROUND_INCREASES_ANCHOR}` };
  if (isAbilities(issue)) return { step: 'abilities', selector: `#${ABILITY_METHOD_ANCHOR}` };
  if (path === 'background') return { step: 'origin', selector: null };
  if (path === 'species') return { step: 'species', selector: null };
  if (path.startsWith('multiclass')) return { step: 'class', selector: '#multiclass' };
  return { step: 'class', selector: null };
}

/** Address of the edit wizard at the place an issue is fixed: its step, and the single choice behind `#` (never sent to the server) */
export function issueHref(editHref: string, issue: Issue, resolved: ResolvedBuild): string {
  const { step, selector } = issueTarget(issue, resolved);
  return `${editHref}?step=${step}${selector ?? ''}`;
}

/** The anchor `issueHref` put into an address, null for anything else */
export const anchorOf = (hash: string): string | null => (/^#[a-zA-Z][a-zA-Z0-9_-]{0,199}$/.test(hash) ? hash : null);

export type ChecklistState = 'done' | 'open' | 'warning';

export type ChecklistTask =
  | { kind: 'class' | 'background' | 'species' | 'method' | 'increases' | 'name' }
  | { kind: 'slot'; slot: ChoiceSlot }
  /** An open point or warning of the engine no task above covers */
  | { kind: 'issue'; issue: Issue };

export interface ChecklistItem {
  id: string;
  step: ChecklistStep;
  task: ChecklistTask;
  state: ChecklistState;
  selector: string | null;
  /** Everything that is wrong with what is chosen; a choice that is only missing says so by its task */
  issues?: readonly Issue[];
}

/** What the engine reports about one task */
interface Claim {
  open: readonly Issue[];
  warning: boolean;
}

/** Nothing is wrong yet, the choice only waits to be made */
const onlyMissing = (issue: Issue) => issue.severity === 'incomplete' && issue.code !== 'content.former';

const STEP_ORDER: readonly ChecklistStep[] = ['class', 'subclass', 'class-options', 'spells', 'origin', 'species', 'languages', 'abilities', 'details'];

/**
 * Every task of the build in step order: class, the choice slots, background,
 * species, ability method and background increases, the name; then the
 * engine's remaining open points and warnings at their step
 */
export function wizardChecklist(resolved: ResolvedBuild, issues: readonly Issue[], name: string): ChecklistItem[] {
  const build = resolved.build;
  const open = issues.filter((issue) => issue.severity !== 'warning');
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  const covered = new Set<Issue>();
  const claim = (match: (issue: Issue) => boolean): Claim => {
    const hits = issues.filter(match);
    hits.forEach((issue) => covered.add(issue));
    return { open: hits.filter((issue) => open.includes(issue)), warning: hits.some((issue) => warnings.includes(issue)) };
  };
  const stateOf = (done: boolean, claimed: Claim): Pick<ChecklistItem, 'state' | 'issues'> => {
    const wrong = done ? claimed.open : claimed.open.filter((issue) => !onlyMissing(issue));
    if (wrong.length > 0) return { state: 'open', issues: wrong };
    return { state: !done ? 'open' : claimed.warning ? 'warning' : 'done' };
  };
  const items: ChecklistItem[] = [];

  items.push({ id: 'class', step: 'class', task: { kind: 'class' }, ...stateOf(!!build.class, claim((issue) => issue.path === 'class' || isClassLevel(issue))), selector: null });
  for (const slot of resolved.slots) {
    if (slot.options === null) continue;
    // Places that may stay free come as a warning (`freePlacesAsHints`)
    const claimed = claim((issue) => slotOf(resolved.slots, issue.path ?? '') === slot);
    items.push({ id: `slot:${slot.id}`, step: slotStep(slot), task: { kind: 'slot', slot }, ...stateOf(!isSlotOpen(slot, resolved.picks) || claimed.warning, claimed), selector: `#${slotAnchorId(slot.id)}` });
  }
  items.push({ id: 'background', step: 'origin', task: { kind: 'background' }, ...stateOf(!!build.background, claim((issue) => issue.path === 'background')), selector: null });
  items.push({ id: 'species', step: 'species', task: { kind: 'species' }, ...stateOf(!!build.species, claim((issue) => issue.path === 'species')), selector: null });
  items.push({ id: 'method', step: 'abilities', task: { kind: 'method' }, ...stateOf(build.abilities !== null, claim((issue) => isAbilities(issue) && !isIncreases(issue))), selector: `#${ABILITY_METHOD_ANCHOR}` });
  // A species with increases of its own and final scores leave nothing to choose here
  if (startingIncreases(resolved) === 'background') items.push({ id: 'increases', step: 'abilities', task: { kind: 'increases' }, ...stateOf(!!build.background, claim(isIncreases)), selector: `#${BACKGROUND_INCREASES_ANCHOR}` });
  items.push({ id: 'name', step: 'details', task: { kind: 'name' }, state: name.trim() ? 'done' : 'open', selector: null });

  // What the engine reports beyond the tasks, once per message code and place
  const seen = new Set<string>();
  for (const issue of issues) {
    if (covered.has(issue)) continue;
    const key = `${issue.code}|${issue.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const target = issueTarget(issue, resolved);
    items.push({ id: `issue:${key}`, step: target.step, task: { kind: 'issue', issue }, state: issue.severity === 'warning' ? 'warning' : 'open', selector: target.selector });
  }
  return items.sort((a, b) => STEP_ORDER.indexOf(a.step) - STEP_ORDER.indexOf(b.step));
}

/** Open tasks first in step order: where "Finish" jumps */
export const firstOpen = <T extends { state: ChecklistState }>(items: readonly T[]): T | null => items.find((item) => item.state === 'open') ?? null;
