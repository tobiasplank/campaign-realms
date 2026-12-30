/**
 * How a dice stream entry reads (plan 20261215_plan_play_streams_and_casting.md):
 * wizard rolls, sheet rolls and casts, shared by the cockpit chat and the
 * dashboard stream board.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/rollStream';
import '../../../i18n/parts/characters';
import { rollTotal, type StreamRoll } from '../../../lib/campaign/rollStream';
import { formatMessage } from '../../../lib/ui/format';
import { formatModifier, localDice, parseDice } from '../../../lib/play/dice';

/** What the entry is about: the wizard occasion, the sheet's label or the cast spell */
export function occasionText(roll: StreamRoll, t: TranslationDictionary['rollStream']): string {
  const { occasion } = roll;
  switch (occasion.kind) {
    case 'ability-scores':
      return t.occasions['ability-scores'];
    case 'sheet':
      return occasion.label;
    case 'unrolled':
      // Which conditions stands with who asked (AskRolls.tsx); their names would come with every campaign page
      return occasion.fails ? formatMessage(t.occasions.fails, { label: occasion.label }) : occasion.label;
    case 'cast':
      if (occasion.repair) {
        const { item, character, caster } = occasion.repair;
        return formatMessage(caster ? t.occasions.repairBy : t.occasions.repair, { spell: occasion.spell, item, character, caster: caster ?? '' });
      }
      return formatMessage(occasion.level === 0 ? t.occasions.castCantrip : t.occasions.cast, { spell: occasion.spell, level: occasion.level });
    default:
      return formatMessage(t.occasions[occasion.kind], { level: occasion.level });
  }
}

/** How a stream entry reads as plain text (MCP tools): title, dice detail and result (none for a cast) */
export function rollLine(roll: StreamRoll, dictionary: TranslationDictionary): { title: string; detail: string | null; result: string | null } {
  const labels = dictionary.characters.rolls;
  const title = occasionText(roll, dictionary.rollStream);
  if (roll.occasion.kind === 'cast' || roll.occasion.kind === 'unrolled') return { title, detail: null, result: null };
  const formula = localDice(roll.formula, labels);
  if (roll.occasion.kind === 'sheet') {
    const marks = [roll.mode ? labels[roll.mode] : null, roll.natural ? labels[roll.natural] : null].filter(Boolean).join(' · ');
    const dice = roll.groups[0] ?? [];
    const shown = dice.length === 0 ? null : roll.formula.startsWith('1d20') && dice.length === 2 ? dice.join(' | ') : dice.join(' + ');
    return { title: marks ? `${title} · ${marks}` : title, detail: shown ? `${formula} (${shown})` : formula, result: String(rollTotal(roll)) };
  }
  if (roll.groups.length > 1) return { title, detail: `${formula} × ${roll.groups.length}`, result: roll.groups.map((group) => group.join(' ')).join(' | ') };
  return { title, detail: formula, result: roll.groups[0].length > 1 ? `${roll.groups[0].join(' + ')} = ${rollTotal(roll)}` : String(rollTotal(roll)) };
}

/** One die of a roll as the stream shows it: dropped dice are struck through */
export interface ShownDie {
  value: number;
  dropped: boolean;
}

/** A roll set apart in parts (plan 20261219_plan_ui_feedback_round.md, 3.2) */
export interface RollView {
  title: string;
  /** Advantage, disadvantage, critical hit, fumble */
  marks: string[];
  formula: string | null;
  /** Dice of a single group (sheet rolls, hit points) */
  dice: ShownDie[];
  /** The result as the badge shows it; null for a cast */
  result: string | null;
  /** A natural 20 or 1 on the d20 */
  natural: 'critical' | 'fumble' | null;
  /** Ability scores: one score per group of 4d6 with the lowest die dropped */
  scores: { total: number; dice: ShownDie[] }[] | null;
  icon: 'dices' | 'wand' | 'heart-pulse' | 'abilities';
}

/** Index of the die a group drops: the lowest of 4d6, the other d20 with advantage or disadvantage */
function droppedIndex(dice: readonly number[], drop: 'lowest' | 'highest'): number {
  let index = 0;
  for (let i = 1; i < dice.length; i++) if (drop === 'lowest' ? dice[i] < dice[index] : dice[i] > dice[index]) index = i;
  return index;
}

/** The bonus of a roll whose formula names only the dice, so that dice and result add up for the reader */
function missingBonus(roll: StreamRoll): string {
  const dice = parseDice(roll.formula);
  return roll.modifier && dice?.modifier === 0 ? formatModifier(roll.modifier) : '';
}

export function rollView(roll: StreamRoll, dictionary: TranslationDictionary): RollView {
  const labels = dictionary.characters.rolls;
  const title = occasionText(roll, dictionary.rollStream);
  const base = { title, marks: [] as string[], formula: null as string | null, dice: [] as ShownDie[], result: null as string | null, natural: null as RollView['natural'], scores: null as RollView['scores'] };
  const { occasion } = roll;
  if (occasion.kind === 'cast') return { ...base, icon: 'wand' };
  if (occasion.kind === 'unrolled') return { ...base, icon: 'dices' };
  const formula = localDice(roll.formula, labels);
  if (occasion.kind === 'ability-scores') {
    const scores = roll.groups.map((group) => {
      const drop = group.length === 4 ? droppedIndex(group, 'lowest') : -1;
      return { total: group.reduce((sum, value, index) => (index === drop ? sum : sum + value), 0), dice: group.map((value, index) => ({ value, dropped: index === drop })) };
    });
    return { ...base, formula, scores, result: scores.map((score) => score.total).join(' · '), icon: 'abilities' };
  }
  const group = roll.groups[0] ?? [];
  if (occasion.kind === 'sheet') {
    const bonus = missingBonus(roll);
    const twoD20 = roll.formula.startsWith('1d20') && group.length === 2 && roll.mode !== undefined;
    const drop = twoD20 ? droppedIndex(group, roll.mode === 'advantage' ? 'lowest' : 'highest') : -1;
    return {
      ...base,
      marks: [roll.mode ? labels[roll.mode] : null, roll.natural ? labels[roll.natural] : null].filter((mark): mark is string => Boolean(mark)),
      formula: formula + bonus,
      dice: group.map((value, index) => ({ value, dropped: index === drop })),
      result: String(rollTotal(roll)),
      natural: roll.natural ?? null,
      icon: 'dices',
    };
  }
  // Hit points: one group per level in the starting hit points
  if (roll.groups.length > 1) return { ...base, formula: `${formula} × ${roll.groups.length}`, dice: roll.groups.flat().map((value) => ({ value, dropped: false })), result: String(rollTotal(roll)), icon: 'heart-pulse' };
  return { ...base, formula, dice: group.map((value) => ({ value, dropped: false })), result: String(rollTotal(roll)), icon: 'heart-pulse' };
}
