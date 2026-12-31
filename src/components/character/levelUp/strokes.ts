/**
 * The two strokes behind the portrait of "Done" (LevelUpDone.tsx) stand for
 * the character: the upper one for the first class, the lower one for the
 * background. The colors themselves are in level-up.late.css. Own classes and
 * backgrounds have none of their own, but always get the same one.
 */
import { contentKey } from '../../../lib/srd/content';

export const CLASS_STROKES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'] as const;
export const BACKGROUND_STROKES = ['acolyte', 'criminal', 'sage', 'soldier', 'dawn', 'moss', 'mist', 'heather'] as const;

/** Always the same number for the same text (FNV-1a) */
function numberOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  // The last bits alone differ too little between ids that follow each other
  return (hash ^ (hash >>> 15)) >>> 0;
}

/** Null without a choice: the stroke stays golden */
function strokeOf(ref: string | null, kind: 'class' | 'background', names: readonly string[]): string | null {
  if (!ref) return null;
  const known = names.find((name) => ref === `srd:${kind}:${name}`);
  return `var(--stroke-${kind}-${known ?? names[numberOf(contentKey(ref)) % names.length]})`;
}

export const strokesOf = (build: { class: string | null; background: string | null }): readonly [string | null, string | null] => [
  strokeOf(build.class, 'class', CLASS_STROKES),
  strokeOf(build.background, 'background', BACKGROUND_STROKES),
];
