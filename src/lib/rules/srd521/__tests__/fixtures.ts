/** SRD 5.2.1 content from the bundled JSON files, and build helpers for tests */
import { readFileSync } from 'node:fs';
import type { ContentKind } from '../../../srd/content.ts';
import { createRulesContent, type ContentSource } from '../content.ts';
import { createEmptyBuild } from '../index.ts';
import type { CharacterBuild } from '../types.ts';

const FILES: [ContentKind, string][] = [
  ['class', 'classes'],
  ['subclass', 'subclasses'],
  ['species', 'species'],
  ['background', 'backgrounds'],
  ['feat', 'feats'],
  ['item', 'items'],
  ['language', 'languages'],
  ['spell', 'spells'],
];

export function loadSrdSources(): ContentSource[] {
  const sources: ContentSource[] = [];
  for (const [kind, file] of FILES) {
    const url = new URL(`../../../../data/srd/5.2.1/${file}.json`, import.meta.url);
    for (const row of JSON.parse(readFileSync(url, 'utf8'))) sources.push({ kind, ...row });
  }
  return sources;
}

export const srd = createRulesContent(loadSrdSources());

export const ref = (kind: ContentKind, slug: string) => `srd:${kind}:${slug}`;

export function makeBuild(patch: Partial<CharacterBuild> = {}): CharacterBuild {
  return { ...createEmptyBuild(), ...patch };
}

/** Human Soldier Fighter at level 1 with every decision made */
export function fighterBuild(): CharacterBuild {
  return makeBuild({
    class: ref('class', 'fighter'),
    background: ref('background', 'soldier'),
    species: ref('species', 'human'),
    abilities: { method: 'standard-array', base: { str: 15, dex: 14, con: 13, int: 8, wis: 10, cha: 12 } },
    backgroundBonus: { str: 2, con: 1 },
    alignment: 'neutral-good',
    choices: {
      'class.skills': ['perception', 'insight'],
      'class.equipment': ['a'],
      'class.feature.fighting-style.feat': [ref('feat', 'defense')],
      'class.feature.weapon-mastery.weapons': [ref('item', 'greatsword'), ref('item', 'flail'), ref('item', 'javelin')],
      'background.tools.0': [ref('item', 'dice')],
      'background.equipment': ['a'],
      'species.size': ['medium'],
      'species.trait.skillful.skill': ['stealth'],
      'species.trait.versatile.feat': [ref('feat', 'alert')],
      languages: [ref('language', 'elvish'), ref('language', 'dwarvish')],
    },
  });
}
