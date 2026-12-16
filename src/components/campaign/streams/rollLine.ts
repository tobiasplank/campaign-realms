/**
 * How a dice stream entry reads (plan 20261215_plan_play_streams_and_casting.md):
 * wizard rolls, sheet rolls and casts, shared by the cockpit chat and the
 * dashboard stream board.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import { rollTotal, type StreamRoll } from '../../../lib/campaign/rollStream';
import { formatMessage } from '../../../lib/ui/format';
import { localDice } from '../../../lib/play/dice';

/** What the entry is about: the wizard occasion, the sheet's label or the cast spell */
export function occasionText(roll: StreamRoll, t: TranslationDictionary['rollStream']): string {
  const { occasion } = roll;
  switch (occasion.kind) {
    case 'ability-scores':
      return t.occasions['ability-scores'];
    case 'sheet':
      return occasion.label;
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

/** How a stream entry reads: title, dice detail and result (none for a cast) */
export function rollLine(roll: StreamRoll, dictionary: TranslationDictionary): { title: string; detail: string | null; result: string | null } {
  const t = dictionary.rollStream;
  const labels = dictionary.characters.rolls;
  const title = occasionText(roll, t);
  if (roll.occasion.kind === 'cast') return { title, detail: null, result: null };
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
