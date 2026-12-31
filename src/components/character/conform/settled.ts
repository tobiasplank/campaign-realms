/**
 * What an adjustment changes while its ability scores still have to be rolled
 * (redesign, stage 6): hit points, saves and the like follow from the scores
 * and are left out, or the comparison would show values nobody has yet.
 */
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { deriveCharacterSheet } from '../../../lib/rules/srd521/derive';
import type { CharacterBuild, CharacterSheet } from '../../../lib/rules/srd521/types';
import type { Difference } from '../proposalText';

/** What changes whatever the scores will be: the same with the lowest and with the highest */
export function settledDifferences(build: CharacterBuild, content: RulesContent, differences: (sheet: CharacterSheet) => Difference[]): Difference[] {
  const [low, high] = [3, 18].map((score) => {
    const base = { str: score, dex: score, con: score, int: score, wis: score, cha: score };
    return differences(deriveCharacterSheet({ ...build, abilities: { method: 'manual', base } }, content));
  });
  return low.filter((row) => high.some((other) => other.label === row.label && other.after === row.after));
}
