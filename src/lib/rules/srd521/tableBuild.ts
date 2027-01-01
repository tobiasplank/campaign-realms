/**
 * The build with the choices of the table, where a level up starts
 * (`LevelUpWizard`). Apart from restChoices.ts, which every sheet and fight loads.
 */
import { resolveBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import type { RestBase } from './parse.ts';
import { withRestChoices } from './restChoices.ts';
import type { CharacterBuild } from './types.ts';

/** The choices of the play state that differ from the sheet */
export interface TableChoices {
  restChoices?: Readonly<Record<string, readonly string[]>>;
  restBase?: Readonly<Record<string, RestBase>>;
}

/**
 * The build a level up starts from: with the picks that count at the table,
 * so a new level neither offers a spell that is prepared already nor brings
 * one back that was replaced after a rest. The level up stores them with the
 * sheet; what is no slot of the build (the High Elf cantrip) stays with the play state.
 */
export function buildAtTable(build: CharacterBuild, { restChoices, restBase }: TableChoices, content: RulesContent, sheet: number): CharacterBuild {
  const ids = new Set(resolveBuild(build, content).slots.map(({ id }) => id));
  return withRestChoices(build, Object.fromEntries(Object.entries(restChoices ?? {}).filter(([id]) => ids.has(id))), content, restBase, sheet);
}
