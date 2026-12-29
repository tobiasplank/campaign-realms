/**
 * A character checked against its campaign (plan section 7.11): the content
 * this character may use (SRD as the campaign changed it plus its unlocks,
 * with accepted party memberships), the rules check and the problems in
 * dependency order. Used by player management and the takeover page; runs
 * in the browser with the DM key.
 */
import { characterContentSources, contentDependencies, isCharacterOptionKind, setCharacterOption } from '../campaignContent/characterContent';
import { updateRulesetManifest } from '../campaignContent/library';
import { reconcileUnlocks } from '../campaignContent/unlocks';
import { parseContentRef } from '../srd/content';
import type { CharacterOptionRule } from '../campaignContent/payload';
import { createRulesContent, type ContentSource, type RulesContent } from '../rules/srd521/content';
import { resolveBuild, type ResolvedBuild } from '../rules/srd521/choices';
import { validateCharacterBuild } from '../rules/srd521/validate';
import { characterProblems, type Problem } from '../rules/srd521/problems';
import { toCheckOptions, type CampaignCharacterRules } from '../campaign/rules';
import { partiesOf } from '../campaign/parties';
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import type { CharacterBuild, ChoiceSlot, Issue } from '../rules/srd521/types';
import type { BuildChange, BuildField } from '../rules/srd521/proposals';
import { ABILITIES, type Ability } from '../srd/vocabulary';
import { contentForCharacter, type CampaignContext } from './campaignContext';

export interface CharacterCheck {
  resolved: ResolvedBuild;
  issues: Issue[];
  problems: Problem[];
}

/** `joined`: a DM approved the character before, so the starting level no longer counts */
export function checkCharacter(build: CharacterBuild, content: RulesContent, rules: CampaignCharacterRules, joined: boolean): CharacterCheck {
  const issues = validateCharacterBuild(build, content, toCheckOptions(rules, joined));
  const resolved = resolveBuild(build, content);
  return { resolved, issues, problems: characterProblems(resolved, issues, content) };
}

/** Stable key of a problem across re-checks */
export const problemKey = (problem: Problem): string => `${problem.issue.code}|${problem.issue.path ?? ''}`;

/**
 * What a DM may offer in the takeover: the character's content plus every
 * other campaign entry of a character option kind (also DM-only ones), as
 * if unlocked for this character. `pending` names the entries that are not
 * unlocked for it yet; sending the proposal unlocks them.
 */
export function takeoverContent(sources: ContentSource[], context: CampaignContext, characterId: string): { content: RulesContent; pending: Set<string> } {
  const { manifest } = context.library.ruleset;
  const current = contentForCharacter(sources, context, characterId);
  const options = { ...manifest.characterOptions };
  for (const row of context.library.entries) {
    if (!isCharacterOptionKind(row.kind) || options[row.id]) continue;
    // Variants stand in for their SRD original already
    if (parseContentRef(row.payload.lineageId)?.source === 'srd') continue;
    options[row.id] = { scope: { parties: [], characters: [characterId] } };
  }
  const rows = context.library.entries.map((row) => (row.visibility === 'gm' && options[row.id] ? { ...row, visibility: 'selected' as const } : row));
  const extended = { ...manifest, characterOptions: Object.fromEntries(Object.entries(options).map(([id, rule]) => [id, rule.scope === 'all' ? rule : { ...rule, scope: { ...rule.scope, characters: [...new Set([...rule.scope.characters, characterId])] } }])) };
  const content = createRulesContent(characterContentSources(sources, extended, rows, context.revisions, { characterId, partyIds: partiesOf(characterId, context.memberships, true) }));
  const kinds = ['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item'] as const;
  const available = new Set(kinds.flatMap((kind) => current.list(kind).map((entry) => entry.ref)));
  const pending = new Set(kinds.flatMap((kind) => content.list(kind).map((entry) => entry.ref)).filter((ref) => !available.has(ref)));
  return { content, pending };
}

/**
 * Unlocks campaign content for one character (adds it to the existing
 * scope), with the content it needs, and re-encrypts it for the player.
 */
export async function unlockForCharacter(campaignId: string, keys: CampaignKeys, identity: Identity, context: CampaignContext, characterId: string, refs: readonly string[]): Promise<void> {
  const ids = new Set<string>();
  for (const value of refs) {
    const ref = parseContentRef(value);
    if (ref?.source !== 'campaign') continue;
    const row = context.library.entries.find((entry) => entry.id === ref.contentId);
    if (!row) continue;
    ids.add(row.id);
    for (const dependency of contentDependencies(row)) if (context.library.entries.some((entry) => entry.id === dependency)) ids.add(dependency);
  }
  if (ids.size === 0) return;
  await updateRulesetManifest(campaignId, keys, identity, context.library.ruleset, (manifest) =>
    [...ids].reduce((next, id) => {
      const rule: CharacterOptionRule | undefined = next.characterOptions[id];
      if (rule?.scope === 'all') return next;
      const scope = rule ? rule.scope : { parties: [], characters: [] };
      return setCharacterOption(next, [id], { ...rule, scope: { parties: scope.parties, characters: [...new Set([...scope.characters, characterId])] } });
    }, manifest),
  );
  await reconcileUnlocks(campaignId, keys, identity);
}

/** What the DM can offer for a problem */
export type ProblemTarget =
  | { kind: 'field'; field: BuildField; current: string | null; options: string[] }
  | { kind: 'pick'; slot: ChoiceSlot; from: string | null; options: string[] }
  | { kind: 'level'; to: number }
  /** Too many picks: the DM chooses `count` of them to remove */
  | { kind: 'remove'; slot: ChoiceSlot; picks: string[]; count: number }
  /** The increases of the background, chosen anew among the abilities it allows */
  | { kind: 'increases'; allowed: readonly Ability[] }
  | { kind: 'note' };

/**
 * Replaces the class, background or species. Increases a new background
 * doesn't allow go with the former one, so the sheet shows the choice as
 * open instead of keeping them silently; fitting ones stay.
 */
export function replaceField(build: CharacterBuild, content: RulesContent, field: BuildField, to: string): Extract<BuildChange, { kind: 'field' }> {
  const allowed = field === 'background' ? content.get('background', to)?.data.abilityScores : undefined;
  const misfit = allowed !== undefined && ABILITIES.some((ability) => build.backgroundBonus[ability] && !allowed.includes(ability));
  return { kind: 'field', field, to, ...(misfit ? { reset: true as const } : {}) };
}

const FIELD_PATHS: Record<string, BuildField> = { class: 'class', background: 'background', species: 'species' };

/**
 * `offer` is the takeover content resolved for the same build: its slots
 * list campaign entries the character may get as well.
 */
export function problemTarget(problem: Problem, build: CharacterBuild, offer: { content: RulesContent; resolved: ResolvedBuild }, rules: CampaignCharacterRules): ProblemTarget {
  const path = problem.issue.path ?? '';
  const field = FIELD_PATHS[path];
  if (field) {
    return { kind: 'field', field, current: build[field], options: offer.content.list(field).map((entry) => entry.ref) };
  }
  if (path === 'backgroundBonus' && offer.resolved.background) return { kind: 'increases', allowed: offer.resolved.background.data.abilityScores };
  if (problem.issue.code.startsWith('level.') && rules.maxStartingLevel && build.level > rules.maxStartingLevel) {
    return { kind: 'level', to: rules.maxStartingLevel };
  }
  if (problem.slotId) {
    const slot = offer.resolved.slots.find((candidate) => candidate.id === problem.slotId);
    const picks = slot ? (build.choices[slot.id] ?? []) : [];
    if (slot && problem.issue.code === 'choice.too-many' && picks.length > slot.count) {
      return { kind: 'remove', slot, picks, count: picks.length - slot.count };
    }
    if (slot?.options) {
      const ref = problem.issue.params?.ref;
      const from = typeof ref === 'string' && picks.includes(ref) ? ref : null;
      return { kind: 'pick', slot, from, options: slot.options.filter((option) => option === from || !picks.includes(option)) };
    }
  }
  return { kind: 'note' };
}
