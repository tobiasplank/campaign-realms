/**
 * Works out what `character_update` would change (plan
 * 20261222_plan_assistant_reading_and_book_content.md, step 6), without
 * reading or writing anything: the points of the proposal the player
 * confirms, and the inventory entry. Everything is checked with the same
 * rules engine as the character wizard; problems a change would add stop it.
 */
import { parseContentRef } from '../../src/lib/srd/content';
import { ABILITIES, type Ability } from '../../src/lib/srd/schema';
import { purseDelta, type Purse } from '../../src/lib/campaign/currency';
import type { HeldItem, Holdings, ItemChange } from '../../src/lib/campaign/inventory';
import { resolvedAbilityScores, SCORE_MAX, SCORE_MIN } from '../../src/lib/rules/srd521/abilities';
import { pruneChoices, resolveBuild, type ResolvedBuild } from '../../src/lib/rules/srd521/choices';
import type { RulesContent } from '../../src/lib/rules/srd521/content';
import type { CharacterStorySection, StoryField } from '../../src/lib/rules/srd521/parse';
import { applyChange, type BuildChange } from '../../src/lib/rules/srd521/proposals';
import type { AbilityScores, CharacterBuild, ChoiceSlot, Issue } from '../../src/lib/rules/srd521/types';
import { validateCharacterBuild, type RulesOptions } from '../../src/lib/rules/srd521/validate';
import type { RulesLabels } from '../../src/components/character/labels';
import { InputError } from './input';
import { findOption } from './tools/characters';

/** What the caller asked for; absent parts stay as they are */
export interface SheetRequest {
  species?: string;
  background?: string;
  backgroundBonus?: Partial<Record<Ability, number>>;
  /** Final values; abilities left out keep the score they have */
  abilities?: Partial<AbilityScores>;
  choices?: Record<string, string[]>;
  story?: Partial<Record<StoryField, string>>;
}

export interface SheetPlan {
  changes: BuildChange[];
  before: CharacterBuild;
  /** The build once the player accepted everything */
  after: CharacterBuild;
  /** Rule errors the sheet doesn't have now; they stop the change */
  problems: Issue[];
  /** Choices that stay open afterwards */
  open: ChoiceSlot[];
}

const OPTIONS_SHOWN = 30;

/** The option of a choice for a stored value, a slug or a name as one of `labels` shows it */
function findPick(slot: ChoiceSlot, options: readonly string[], value: string, resolved: ResolvedBuild, labels: readonly RulesLabels[]): string | null {
  const wanted = value.trim().toLowerCase();
  return (
    options.find((option) => option.toLowerCase() === wanted) ??
    options.find((option) => parseContentRef(option)?.source === 'srd' && option.split(':')[2] === wanted) ??
    options.find((option) => labels.some((language) => language.pick(slot, option, resolved).toLowerCase() === wanted)) ??
    null
  );
}

export const optionList = (slot: ChoiceSlot, resolved: ResolvedBuild, labels: RulesLabels): string => {
  if (!slot.options) return 'depends on another open choice';
  const names = slot.options.slice(0, OPTIONS_SHOWN).map((option) => {
    const name = labels.pick(slot, option, resolved);
    return name === option ? option : `${name} [${option}]`;
  });
  const more = slot.options.length - OPTIONS_SHOWN;
  return `${names.join(', ')}${more > 0 ? ` and ${more} more (character_options)` : ''}`;
};

function matchPicks(slot: ChoiceSlot, values: readonly string[], resolved: ResolvedBuild, labels: readonly RulesLabels[]): string[] {
  if (values.length > slot.count) throw new InputError(`The choice "${slot.id}" takes ${slot.count}, not ${values.length}.`);
  return values.map((value) => {
    const pick = findPick(slot, slot.options ?? [], value, resolved, labels);
    if (!pick) throw new InputError(`"${value}" is not an option of the choice "${slot.id}". Options: ${optionList(slot, resolved, labels[0])}`);
    return pick;
  });
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

/**
 * Typed-in base values that end at the wanted scores: feats still add their
 * points on top of final scores, so what they add comes off the base.
 */
export function baseForScores(build: CharacterBuild, content: RulesContent, wanted: AbilityScores): AbilityScores {
  let base = { ...wanted };
  for (let round = 0; round < 10; round += 1) {
    const reached = resolvedAbilityScores(resolveBuild(applyChange(build, { kind: 'abilities', base }), content));
    const off = ABILITIES.filter((ability) => reached[ability] !== wanted[ability]);
    if (off.length === 0) return base;
    base = { ...base };
    for (const ability of off) {
      base[ability] += wanted[ability] - reached[ability];
      if (base[ability] < SCORE_MIN || base[ability] > SCORE_MAX) break;
    }
    if (ABILITIES.some((ability) => base[ability] < SCORE_MIN || base[ability] > SCORE_MAX)) break;
  }
  throw new InputError('These final scores cannot be reached with the feats of the character. Change the feat choices too.');
}

/**
 * The points of the proposal in the order they build on each other: species
 * and background first, then choices (some open only through others), then
 * the scores. `labels`: the caller's language first.
 */
export function planSheet(build: CharacterBuild, content: RulesContent, request: SheetRequest, labels: readonly RulesLabels[], story: CharacterStorySection | null, options: RulesOptions = {}): SheetPlan {
  const changes: BuildChange[] = [];
  let current = build;
  const add = (change: BuildChange) => {
    changes.push(change);
    current = applyChange(current, change);
  };

  for (const field of ['species', 'background'] as const) {
    const value = request[field];
    if (value === undefined) continue;
    const ref = findOption(content, field, value);
    if (!ref) throw new InputError(`"${value}" is not a ${field} this character may take. Use character_options with the campaign and the character.`);
    if (ref !== current[field]) add({ kind: 'field', field, to: ref, reset: true });
  }

  const waiting = new Map(Object.entries(request.choices ?? {}));
  while (waiting.size > 0) {
    const resolved = resolveBuild(current, content);
    // One at a time: a pick may open, close or change the choices after it
    const slot = resolved.slots.find((candidate) => waiting.has(candidate.id) && (candidate.options !== null || waiting.get(candidate.id)?.length === 0));
    if (!slot) {
      throw new InputError(`Unknown choices: ${[...waiting.keys()].join(', ')}. The character has: ${resolved.slots.map((candidate) => candidate.id).join(', ')}.`);
    }
    const picks = matchPicks(slot, waiting.get(slot.id) ?? [], resolved, labels);
    waiting.delete(slot.id);
    if (!same(picks, current.choices[slot.id] ?? [])) add({ kind: 'choice', slotId: slot.id, picks });
  }

  if (request.backgroundBonus) add({ kind: 'background-bonus', bonus: request.backgroundBonus });
  if (request.abilities) {
    const wanted = { ...resolvedAbilityScores(resolveBuild(build, content)), ...request.abilities };
    const now = resolvedAbilityScores(resolveBuild(current, content));
    if (ABILITIES.some((ability) => now[ability] !== wanted[ability])) add({ kind: 'abilities', base: baseForScores(current, content, wanted) });
  }

  for (const [field, text] of Object.entries(request.story ?? {}) as [StoryField, string][]) {
    if (story?.fields[field] !== text) add({ kind: 'story', field, text });
  }

  const after = pruneChoices(current, content);
  const key = (issue: Issue) => `${issue.code}|${issue.path}|${JSON.stringify(issue.params ?? {})}`;
  const had = new Set(validateCharacterBuild(build, content, options).map(key));
  const problems = validateCharacterBuild(after, content, options).filter((issue) => issue.severity === 'error' && !had.has(key(issue)));
  const open = resolveBuild(after, content).slots.filter((slot) => slot.count > (after.choices[slot.id]?.length ?? 0));
  return { changes, before: build, after, problems, open };
}

export interface ItemRequest {
  /** Reference, slug or name; with `freeText` the text of the line */
  item: string;
  /** Pieces to add, negative to take away */
  quantity: number;
  freeText?: boolean;
}

export interface ItemStep {
  /** The line as the inventory names it: a reference or a free text */
  line: string;
  free: boolean;
  before: number;
  after: number;
}

export interface InventoryPlan {
  coins: Purse;
  coinsBefore: Purse;
  items: ItemChange[];
  steps: ItemStep[];
}

/** Campaign items keep their id over revisions */
function sameItem(a: string, b: string): boolean {
  if (a === b) return true;
  const [left, right] = [parseContentRef(a), parseContentRef(b)];
  return left?.source === 'campaign' && right?.source === 'campaign' && left.contentId === right.contentId;
}

const isLine = (held: HeldItem, line: string, free: boolean) => ('ref' in held ? !free && sameItem(held.ref, line) : free && held.name.toLowerCase() === line.toLowerCase());

/** One inventory entry: coins as totals, items as pieces to add or take. Nothing is taken that isn't there. */
export function planInventory(holdings: Holdings, content: RulesContent, coins: Purse, items: readonly ItemRequest[], defaultCondition: string | null): InventoryPlan {
  const changes: ItemChange[] = [];
  const steps: ItemStep[] = [];
  for (const { item, quantity, freeText } of items) {
    const ref = freeText ? null : findOption(content, 'item', item);
    const free = ref === null;
    const text = item.trim();
    const lines = holdings.items.filter((held) => isLine(held, ref ?? text, free));
    if (free && !freeText && lines.length === 0) throw new InputError(`"${text}" is not an item of the SRD or of this campaign for this character. Use character_options with kind "item", or "freeText": true for a line without rules.`);
    const line = ref ?? (lines[0] && 'name' in lines[0] ? lines[0].name : text);
    if (steps.some((step) => step.free === free && (free ? step.line === line : sameItem(step.line, line)))) throw new InputError(`"${text}" is named twice. Give each item once.`);
    const held = lines.reduce((sum, entry) => sum + entry.quantity, 0);
    if (quantity < 0 && held < -quantity) throw new InputError(`The character has ${held} of "${text}", so ${-quantity} cannot be taken away.`);
    if (quantity > 0) {
      const condition = !free && defaultCondition ? { condition: defaultCondition } : {};
      changes.push(free ? { name: line, quantity } : { ref: line, quantity, ...condition });
    } else {
      let left = -quantity;
      for (const entry of lines) {
        const taken = Math.min(left, entry.quantity);
        if (taken <= 0) continue;
        changes.push({ ...entry, quantity: -taken });
        left -= taken;
      }
    }
    steps.push({ line, free, before: held, after: held + quantity });
  }
  return { coins: purseDelta(holdings.coins, coins), coinsBefore: holdings.coins, items: changes, steps };
}
