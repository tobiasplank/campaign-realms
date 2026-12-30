/**
 * Rolled ability scores and hit points against the campaign's dice stream
 * (plan documentation/20261228_plan_edit_for_player_and_approvals.md,
 * section 3): a roll the owner made in the stream counts, any other one is
 * like a value typed in by hand. It is a hint where the campaign allows
 * typing scores in, otherwise a DM role has to approve it.
 *
 * The stream keeps its rolls for a while only (message retention). What a DM
 * role approved until then needs no roll any more (approvalNeed.ts).
 */
import { fetchWire } from '../api/client';
import { shared } from '../api/shared';
import { loadOlderCampaignKeys, type CampaignKeys } from '../campaign/keys';
import type { CampaignCharacterRules } from '../campaign/rules';
import { diceFormula } from '../campaign/rollAnnounce';
import { messagesWire, parseRollMessage, RollStreamError, type RollMessage } from '../campaign/rollStream';
import { decryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import type { ResolvedBuild } from '../rules/srd521/choices';
import { averageHitDie, laterLevelDice } from '../rules/srd521/hitPoints';
import type { CharacterBuild, Issue } from '../rules/srd521/types';

export type StreamedRoll = Pick<RollMessage, 'occasion' | 'formula' | 'groups'>;

const sameDice = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((die, index) => die === b[index]);

/** Six groups of dice exactly as one roll in the stream shows them */
const scoresProven = (groups: readonly (readonly number[])[], rolls: readonly StreamedRoll[]): boolean =>
  rolls.some((roll) => roll.occasion.kind === 'ability-scores' && roll.groups.length === groups.length && roll.groups.every((group, index) => sameDice(group, groups[index])));

/** How many of the first hit point rolls one roll for the starting levels shows, from the first on: results of several rolls never mix */
function startingProven(values: readonly number[], dice: readonly number[], roll: StreamedRoll): number {
  const [group] = roll.groups;
  if (roll.occasion.kind !== 'starting-hit-points' || !group || roll.formula !== diceFormula(dice.slice(0, group.length))) return 0;
  const end = group.findIndex((die, index) => die !== values[index]);
  return end === -1 ? group.length : end;
}

/** Levels whose rolled hit points no roll shows; the fixed value of a level or less needs none, everyone may take it */
function unprovenLevels(values: readonly number[], dice: readonly number[], rolls: readonly StreamedRoll[]): number[] {
  const starting = Math.max(0, ...rolls.map((roll) => startingProven(values, dice, roll)));
  return values.flatMap((value, index) => {
    const die = dice[index];
    const level = index + 2;
    if (die === undefined || value <= averageHitDie(die) || index < starting) return [];
    const shown = rolls.some(({ occasion, formula, groups }) => occasion.kind === 'hit-points' && occasion.level === level && formula === `1d${die}` && groups.length === 1 && sameDice(groups[0], [value]));
    return shown ? [] : [level];
  });
}

export const allowsTypedValues = (rules: Pick<CampaignCharacterRules, 'abilityMethods'>): boolean => rules.abilityMethods.includes('manual');

/** What the character rolled that the stream doesn't show */
export function rollIssues(resolved: ResolvedBuild, rolls: readonly StreamedRoll[], rules: Pick<CampaignCharacterRules, 'abilityMethods'>): Issue[] {
  const { abilities, hitPoints } = resolved.build;
  const severity = allowsTypedValues(rules) ? 'warning' : 'error';
  const issues: Issue[] = [];
  // A forbidden method is reported by the rules check already
  if (abilities?.method === 'rolled' && rules.abilityMethods.includes('rolled') && !scoresProven(abilities.rolls ?? [], rolls)) {
    issues.push({ severity, code: 'abilities.roll-unproven', path: 'abilities.rolls' });
  }
  if (hitPoints.method === 'rolled') {
    for (const level of unprovenLevels(hitPoints.rolls, laterLevelDice(resolved), rolls)) {
      issues.push({ severity, code: 'hit-points.roll-unproven', path: `hitPoints.rolls.${level - 2}`, params: { level } });
    }
  }
  return issues;
}

export const hasRolls = (build: CharacterBuild): boolean => build.abilities?.method === 'rolled' || (build.hitPoints.method === 'rolled' && build.hitPoints.rolls.length > 0);

/** The latest rolls one member made, newest first, also those under earlier campaign keys the caller still holds */
async function loadRollsBy(campaignId: string, memberId: string, keys: CampaignKeys, identity: Identity): Promise<RollMessage[]> {
  const { messages } = await fetchWire(`/api/campaigns/${campaignId}/messages?type=roll&sender=${memberId}`, undefined, messagesWire, (status, text) => new RollStreamError(status, text ?? 'load failed'), { requireSuccess: true });
  const current = keys.keys.campaign;
  const older = messages.some((envelope) => envelope.keyVersion !== current?.version) ? await loadOlderCampaignKeys(campaignId, identity) : null;
  const opened = await Promise.all(
    messages.map(async ({ senderId, keyVersion, ciphertext, iv }) => {
      const key = keyVersion === current?.version ? current.key : older?.get(`campaign:${keyVersion}`);
      if (!key || senderId !== memberId) return null;
      // Damaged or foreign ciphertext shows no roll
      return decryptCampaignMessage(key, ciphertext, iv).then(parseRollMessage, () => null);
    }),
  );
  return opened.filter((roll) => roll !== null);
}

/** The rolls a member made in the stream; a roll that counts was sent before the sheet was stored, so new messages don't end the use */
export const loadRollProofs = (campaignId: string, ownerId: string, keys: CampaignKeys, identity: Identity): Promise<StreamedRoll[]> =>
  shared(`roll-proofs:${campaignId}:${ownerId}`, { campaignId, tables: [] }, () => loadRollsBy(campaignId, ownerId, keys, identity));
