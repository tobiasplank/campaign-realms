/**
 * A character checked against its campaign (plan section 7.11): the rules
 * check and the problems in dependency order. Used by player management;
 * runs in the browser with the DM key.
 */
import type { RulesContent } from '../rules/srd521/content';
import { resolveBuild, type ResolvedBuild } from '../rules/srd521/choices';
import { validateCharacterBuild } from '../rules/srd521/validate';
import { characterProblems, type Problem } from '../rules/srd521/problems';
import { toRulesOptions, type CampaignCharacterRules } from '../campaign/rules';
import type { CharacterBuild, Issue } from '../rules/srd521/types';

export interface CharacterCheck {
  resolved: ResolvedBuild;
  issues: Issue[];
  problems: Problem[];
}

export function checkCharacter(build: CharacterBuild, content: RulesContent, rules: CampaignCharacterRules): CharacterCheck {
  const issues = validateCharacterBuild(build, content, toRulesOptions(rules));
  const resolved = resolveBuild(build, content);
  return { resolved, issues, problems: characterProblems(resolved, issues) };
}
