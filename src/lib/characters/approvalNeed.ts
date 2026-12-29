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
import { loadOlderCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { DEFAULT_CHARACTER_RULES, parseCharacterRulesInput, toRulesOptions, type CampaignCharacterRules } from '../campaign/rules';
import type { Identity } from '../crypto/identity';
import { fetchWire } from '../api/client';
import { shared } from '../api/shared';
import { looseObject, narrowed } from '../api/wire';
import { levelForXp, xpForLevel } from '../rules/srd521/advancement';
import { resolveBuild } from '../rules/srd521/choices';
import type { RulesContent } from '../rules/srd521/content';
import { MAX_LEVEL, MIN_LEVEL } from '../rules/srd521/levels';
import type { Companion } from '../rules/srd521/companions';
import { openIssues } from '../rules/srd521/problems';
import type { CharacterSheetSection } from '../rules/srd521/parse';
import type { CharacterBuild, Issue } from '../rules/srd521/types';
import { validateResolved } from '../rules/srd521/validate';
import { CharacterApiError, type SectionHandle } from './client';
import { withoutAllowed, type Allowance } from './allowances';
import { loadAllowances, type AllowancePoints } from './allowanceStore';
import { isGiven, looksGiven } from './givenCompanions';
import { allowsTypedValues, hasRolls, loadRollProofs, rollIssues, type StreamedRoll } from './rollProof';
import { approvalState, approvedSheet, type ApprovalState, type ApprovalTarget } from './sharing';

/** What the decision needs from the campaign */
export interface ApprovalRules {
  mode: ApprovalMode;
  rules: CampaignCharacterRules;
  /** Experience and granted levels; null when they can't be read, so only the starting level counts */
  ledger: AdvancementLedger | null;
  requests: readonly OpenRequest[];
  /** The rolls a member made in the campaign's dice stream */
  rollsOf: (ownerId: string) => Promise<readonly StreamedRoll[]>;
  /** Whether a DM role assigned the companion to the character */
  given: (companion: Companion, characterId: string) => Promise<boolean>;
  /** What DM roles allow on a sheet as it stands; null when it can't be loaded, so nothing counts as allowed */
  allowancesOf: (characterId: string) => AllowancePoints | null;
}

/** When the campaign's rules can't be loaded, only a real approval counts */
export const STRICT_APPROVAL: ApprovalRules = { mode: 'always', rules: DEFAULT_CHARACTER_RULES, ledger: null, requests: [], rollsOf: async () => [], given: async () => false, allowancesOf: () => null };

const rulesWire = looseObject({ rules: narrowed(parseCharacterRulesInput) }, { approval: narrowed((raw) => parseApprovalMode(raw) ?? null) });

export async function loadApprovalRules(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<ApprovalRules> {
  // A server that names no mode is one from before the choice, which wants every change approved
  const { rules, approval: mode = 'always' } = await shared(`approval-rules:${campaignId}`, { campaignId, tables: ['campaigns'] }, () =>
    fetchWire(`/api/campaigns/${campaignId}/character-rules`, undefined, rulesWire, (status, message) => new CharacterApiError(status, message ?? '')),
  );
  const given: ApprovalRules['given'] = async (companion, characterId) => {
    if (!looksGiven(companion) || !keys.state.isDm) return looksGiven(companion);
    if (keys.keys.dm && (await isGiven(companion, characterId, keys.keys.dm.key))) return true;
    for (const [name, key] of await loadOlderCampaignKeys(campaignId, identity)) if (name.startsWith('dm:') && (await isGiven(companion, characterId, key))) return true;
    return false;
  };
  const allowancesOf = await loadAllowances(campaignId, keys, identity).catch((err: unknown) => {
    console.error('[characters] Loading what is allowed on the sheets failed:', err);
    return () => null;
  });
  const proofs = { allowancesOf, rollsOf: (ownerId: string) => loadRollProofs(campaignId, ownerId, keys, identity), given };
  if (rules.advancement === 'free') return { mode, rules, ledger: null, requests: [], ...proofs };
  const [opened, requests] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys)]);
  return { mode, rules, ledger: opened.unreadable ? null : opened.ledger, requests, ...proofs };
}

/**
 * The highest level nobody has to approve: the level a DM role approved last
 * and what the character earned since. While no DM role has approved the
 * character, the campaign's starting level counts instead; a sheet within the
 * rules may never be approved, so that can be for good. Both ways of earning count, so a
 * campaign that changes its way takes nothing back.
 */
export function allowedLevel(context: ApprovalRules, target: Pick<ApprovalTarget, 'characterId' | 'ownerId'>, approvedLevel: number | null): number {
  if (context.rules.advancement === 'free') return MAX_LEVEL;
  const floor = approvedLevel ?? context.rules.maxStartingLevel;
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
      // Assigning the same rolls anew is the player's choice
      return path === 'abilities.rolls' ? (build.abilities?.rolls ?? []) : [build.abilities, build.backgroundBonus];
    case 'backgroundBonus':
      return [build.abilities, build.backgroundBonus];
    case 'multiclass':
      return [build.class, build.multiclass ?? []];
    case 'hitPoints': {
      const roll = /^hitPoints\.rolls\.(\d+)$/.exec(path);
      return roll ? build.hitPoints.rolls[Number(roll[1])] : build.hitPoints;
    }
    case 'purchases':
      return build.purchases;
    case 'level':
      return build.level;
    default:
      return null;
  }
}

const isCampaignRef = (value: string | null): value is string => value !== null && value.startsWith('campaign:');

/** Its name is the player's to change */
const companionReason = ({ id, creature }: Companion): string => `companion:${id}:${creature}`;

/**
 * Everything about a sheet a DM role has to approve, each as one comparable
 * text with whether it breaks a rule (open choices, training, companions and
 * content approved by hand don't); `companions` leaves out those a DM role
 * assigned, `allowed` settles points as they stand
 */
export function approvalReasons({ build, companions = [] }: Pick<CharacterSheetSection, 'build' | 'companions'>, content: RulesContent, rules: CampaignCharacterRules, maxLevel: number, rolls: readonly StreamedRoll[], allowed: readonly Allowance[] = []): Map<string, boolean> {
  const reasons = new Map<string, boolean>();
  const add = (issue: Issue, decision: unknown) => reasons.set(JSON.stringify([issue.code, issue.path ?? '', issue.params ?? {}, decision]), issue.severity === 'error');
  // The open points of the sheet, as its owner sees them: hints and free places among prepared spells ask for nothing
  const resolved = resolveBuild(build, content);
  const issues = [...validateResolved(resolved, content, { ...toRulesOptions(rules), maxLevel }), ...rollIssues(resolved, rolls, rules)];
  for (const issue of openIssues(resolved, withoutAllowed(issues, resolved, allowed), content)) {
    if (issue.code === 'content.homebrew-not-allowed') {
      const refs = [build.class, build.background, build.species, ...(build.multiclass ?? []).map((entry) => entry.class), ...Object.values(build.choices).flat(), ...build.purchases.map((entry) => entry.item), ...Object.values(build.training ?? {}).flat()];
      for (const ref of refs) if (isCampaignRef(ref)) add(issue, ref);
    } else {
      add(issue, decisionAt(build, issue.path ?? ''));
    }
  }
  for (const entry of approvalRequiredPicks(build, content)) reasons.set(`approve:${entry.ref}`, false);
  // Only a DM role adds these; no rule limits them, so the rules check can't tell where they come from
  for (const [kind, values] of Object.entries(build.training ?? {})) for (const value of values) reasons.set(`training:${kind}:${value}`, false);
  for (const companion of companions) reasons.set(companionReason(companion), false);
  return reasons;
}

export interface ApprovalNeed {
  state: ApprovalState;
  /** The sheet counts as it is: approved, or nothing in it needs an approval */
  settled: boolean;
  /** Settled although it breaks a rule, because a DM role approved exactly that before */
  excused: boolean;
  /** Waits because the earlier approval can't be read any more, so nobody knows what it covered */
  renew: boolean;
  /** The highest level that breaks no rule for this character */
  maxLevel: number;
  /** Companions that wait for a DM role */
  companions: readonly Companion[];
}

/** The level the rules check of a sheet measures it by: with an approval nobody can read, no honest limit is known */
export const checkedLevel = ({ renew, maxLevel }: Pick<ApprovalNeed, 'renew' | 'maxLevel'>): number => (renew ? MAX_LEVEL : maxLevel);

/** The owner's rolls where one that can't be found has to wait; without them it does */
async function rollsFor(ownerId: string, build: CharacterBuild, context: ApprovalRules): Promise<readonly StreamedRoll[]> {
  if (!hasRolls(build) || allowsTypedValues(context.rules)) return [];
  return context.rollsOf(ownerId).catch((err: unknown) => {
    console.error('[characters] Looking up the rolls failed:', err);
    return [];
  });
}

/** One nobody can be sure of waits */
const givenTo = (characterId: string, companion: Companion, context: ApprovalRules): Promise<boolean> =>
  context.given(companion, characterId).catch((err: unknown) => {
    console.error('[characters] Checking where a companion comes from failed:', err);
    return false;
  });

/** Whether an opened sheet waits for a DM role */
export async function approvalNeed(
  target: ApprovalTarget,
  sheet: { value: CharacterSheetSection; plaintext: Uint8Array; handle: SectionHandle },
  content: RulesContent,
  context: ApprovalRules,
): Promise<ApprovalNeed> {
  const state = await approvalState(target, sheet.plaintext);
  const approved = state.kind === 'approved' ? sheet.value : state.kind === 'changed' ? await approvedSheet(target, state.approval, sheet.handle) : null;
  // After an approval nobody can read any more its level is unknown, so only what was earned counts.
  // Approvals that didn't load say nothing about a level approved long ago
  const maxLevel = state.kind === 'unread' ? MAX_LEVEL : allowedLevel(context, target, approved?.build.level ?? (state.kind === 'pending' ? null : MIN_LEVEL));
  const answer = { state, settled: false, excused: false, renew: state.kind === 'changed' && !approved, maxLevel, companions: [] };
  if (state.kind === 'approved') return { ...answer, settled: true };
  if (context.mode === 'always') return answer;
  const { build, companions = [] } = sheet.value;
  const [rolls, given] = await Promise.all([rollsFor(target.ownerId, build, context), Promise.all(companions.map((companion) => givenTo(target.characterId, companion, context)))]);
  const taken = companions.filter((_, index) => !given[index]);
  const loaded = context.allowancesOf(target.characterId);
  const allowed = Array.isArray(loaded) ? loaded : [];
  const reasonsWith = (points: readonly Allowance[]) => approvalReasons({ build, companions: taken }, content, context.rules, maxLevel, rolls, points);
  const reasons = reasonsWith(allowed);
  const permitted = allowed.length > 0 && reasonsWith([]).size > reasons.size;
  if (reasons.size === 0) return { ...answer, settled: true, excused: permitted, renew: false };
  const known = approved ? approvalReasons(approved, content, context.rules, maxLevel, []) : new Map<string, boolean>();
  const settled = [...reasons.keys()].every((reason) => known.has(reason));
  return { ...answer, settled, excused: settled && (permitted || [...reasons.values()].includes(true)), companions: taken.filter((companion) => !known.has(companionReason(companion))) };
}
