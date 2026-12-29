/**
 * Whether the current sheet of a character waits for a DM role (plan
 * documentation/20261228_plan_edit_for_player_and_approvals.md, section 3).
 * Unless the campaign wants every change approved, only what breaks its rules
 * or stays open waits, and what a DM role approved once stays approved.
 *
 * Every browser decides this for itself from the decrypted sheet: the server
 * can't, and a DM role never relies on what the player's browser found.
 */
import { approvalRequiredPicks } from '../campaignContent/characterContent';
import { openRequests, standingOf, type AdvancementLedger, type OpenRequest } from '../campaign/advancements';
import { loadAdvancementRequests, loadLedger } from '../campaign/advancementStore';
import { parseApprovalMode, type ApprovalMode } from '../campaign/approvalMode';
import type { CampaignKeys } from '../campaign/keys';
import { DEFAULT_CHARACTER_RULES, parseCharacterRulesInput, toRulesOptions, type CampaignCharacterRules } from '../campaign/rules';
import type { Identity } from '../crypto/identity';
import { fetchWire } from '../api/client';
import { shared } from '../api/shared';
import { looseObject, narrowed } from '../api/wire';
import { levelForXp, xpForLevel } from '../rules/srd521/advancement';
import { resolveBuild } from '../rules/srd521/choices';
import type { RulesContent } from '../rules/srd521/content';
import { MAX_LEVEL, MIN_LEVEL } from '../rules/srd521/levels';
import { characterProblems } from '../rules/srd521/problems';
import type { CharacterSheetSection } from '../rules/srd521/parse';
import type { CharacterBuild, Issue } from '../rules/srd521/types';
import { validateResolved } from '../rules/srd521/validate';
import { CharacterApiError, type SectionHandle } from './client';
import { approvalState, approvedSheet, type ApprovalState, type ApprovalTarget } from './sharing';

/** What the decision needs from the campaign */
export interface ApprovalRules {
  mode: ApprovalMode;
  rules: CampaignCharacterRules;
  /** Experience and granted levels; null when they can't be read, so only the starting level counts */
  ledger: AdvancementLedger | null;
  requests: readonly OpenRequest[];
}

/** When the campaign's rules can't be loaded, only a real approval counts */
export const STRICT_APPROVAL: ApprovalRules = { mode: 'always', rules: DEFAULT_CHARACTER_RULES, ledger: null, requests: [] };

const rulesWire = looseObject({ rules: narrowed(parseCharacterRulesInput) }, { approval: narrowed((raw) => parseApprovalMode(raw) ?? null) });

export async function loadApprovalRules(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<ApprovalRules> {
  // A server that names no mode is one from before the choice, which wants every change approved
  const { rules, approval: mode = 'always' } = await shared(`approval-rules:${campaignId}`, { campaignId, tables: ['campaigns'] }, () =>
    fetchWire(`/api/campaigns/${campaignId}/character-rules`, undefined, rulesWire, (status, message) => new CharacterApiError(status, message ?? '')),
  );
  if (rules.advancement === 'free') return { mode, rules, ledger: null, requests: [] };
  const [opened, requests] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys)]);
  return { mode, rules, ledger: opened.unreadable ? null : opened.ledger, requests };
}

/**
 * The highest level nobody has to approve: the campaign's starting level, the
 * level a DM role approved before and what the character earned since. Both
 * ways of earning count, so a campaign that changes its way takes nothing back.
 */
export function allowedLevel(context: ApprovalRules, target: Pick<ApprovalTarget, 'characterId' | 'ownerId'>, approvedLevel: number | null): number {
  if (context.rules.advancement === 'free') return MAX_LEVEL;
  const floor = Math.max(MIN_LEVEL, context.rules.maxStartingLevel, approvedLevel ?? MIN_LEVEL);
  if (!context.ledger) return floor;
  const own = openRequests(context.ledger, context.requests, new Map([[target.characterId, target.ownerId]]));
  const standing = standingOf(context.ledger, target.characterId, own, context.rules, () => xpForLevel(floor));
  return Math.max(floor, levelForXp(standing.xp), standing.level ?? MIN_LEVEL);
}

/** What an issue is about, so another decision at the same place counts as a new one */
function decisionAt(build: CharacterBuild, path: string): unknown {
  if (Object.hasOwn(build.choices, path)) return [...build.choices[path]].sort();
  switch (path.split('.')[0]) {
    case 'class':
      return build.class;
    case 'background':
      return build.background;
    case 'species':
      return build.species;
    case 'abilities':
    case 'backgroundBonus':
      return [build.abilities, build.backgroundBonus];
    case 'multiclass':
      return [build.class, build.multiclass ?? []];
    case 'hitPoints':
      return build.hitPoints;
    case 'purchases':
      return build.purchases;
    case 'level':
      return build.level;
    default:
      return null;
  }
}

const isCampaignRef = (value: string | null): value is string => value !== null && value.startsWith('campaign:');

/** Everything about a build a DM role has to approve, each as one comparable text */
export function approvalReasons(build: CharacterBuild, content: RulesContent, rules: CampaignCharacterRules, maxLevel: number): Set<string> {
  const reasons = new Set<string>();
  const add = (issue: Issue, decision: unknown) => reasons.add(JSON.stringify([issue.code, issue.path ?? '', issue.params ?? {}, decision]));
  // The open points of the sheet, as its owner sees them: hints and free places among prepared spells ask for nothing
  const resolved = resolveBuild(build, content);
  for (const { issue } of characterProblems(resolved, validateResolved(resolved, content, { ...toRulesOptions(rules), maxLevel }), content)) {
    if (issue.code === 'content.homebrew-not-allowed') {
      const refs = [build.class, build.background, build.species, ...(build.multiclass ?? []).map((entry) => entry.class), ...Object.values(build.choices).flat(), ...build.purchases.map((entry) => entry.item), ...Object.values(build.training ?? {}).flat()];
      for (const ref of refs) if (isCampaignRef(ref)) add(issue, ref);
    } else {
      add(issue, decisionAt(build, issue.path ?? ''));
    }
  }
  for (const entry of approvalRequiredPicks(build, content)) reasons.add(`approve:${entry.ref}`);
  // Only a DM role adds these; no rule limits them, so the rules check can't tell where they come from
  for (const [kind, values] of Object.entries(build.training ?? {})) for (const value of values) reasons.add(`training:${kind}:${value}`);
  return reasons;
}

export interface ApprovalNeed {
  state: ApprovalState;
  /** The sheet counts as it is: approved, or nothing in it needs an approval */
  settled: boolean;
  /** Settled although it breaks a rule, because a DM role approved exactly that before */
  excused: boolean;
  /** The highest level that breaks no rule for this character */
  maxLevel: number;
}

/** Whether an opened sheet waits for a DM role */
export async function approvalNeed(
  target: ApprovalTarget,
  sheet: { value: CharacterSheetSection; plaintext: Uint8Array; handle: SectionHandle },
  content: RulesContent,
  context: ApprovalRules,
): Promise<ApprovalNeed> {
  const state = await approvalState(target, sheet.plaintext);
  const approved = state.kind === 'approved' ? sheet.value : state.kind === 'changed' ? await approvedSheet(target, state.approval, sheet.handle) : null;
  const maxLevel = allowedLevel(context, target, approved?.build.level ?? null);
  if (state.kind === 'approved') return { state, settled: true, excused: false, maxLevel };
  if (context.mode === 'always') return { state, settled: false, excused: false, maxLevel };
  const reasons = approvalReasons(sheet.value.build, content, context.rules, maxLevel);
  if (reasons.size === 0) return { state, settled: true, excused: false, maxLevel };
  if (!approved) return { state, settled: false, excused: false, maxLevel };
  const known = approvalReasons(approved.build, content, context.rules, maxLevel);
  const excused = [...reasons].every((reason) => known.has(reason));
  return { state, settled: excused, excused, maxLevel };
}
