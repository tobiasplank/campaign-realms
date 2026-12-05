/**
 * Rolling from the interactive sheet: rolls the dice, writes the roll log and
 * shows the result as a toast. The advantage mode applies to the next d20
 * roll only, then falls back to normal.
 */
import { useCallback, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import { cryptoRng, parseDice, rollD20, rollFormula, type RollMode } from '../../lib/play/dice';
import { pushRoll, type RollEntry, type RollKind } from '../../lib/play/rollLog';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

type RollLabels = TranslationDictionary['characters']['rolls'];

/** Dice as the player reads them: `12 | 7` for advantage, `3 + 5` for damage */
export function rollDetail(entry: RollEntry, labels: RollLabels): string {
  if (entry.dice.length === 0) return String(entry.total);
  const dice = entry.formula.startsWith('1d20') && entry.dice.length === 2 ? entry.dice.join(' | ') : entry.dice.join(' + ');
  const modifier = entry.modifier === 0 ? '' : entry.modifier > 0 ? `+ ${entry.modifier}` : `- ${Math.abs(entry.modifier)}`;
  const mode = entry.mode === 'advantage' ? ` (${labels.advantage})` : entry.mode === 'disadvantage' ? ` (${labels.disadvantage})` : '';
  return `${formatMessage(labels.detail, { dice, modifier }).trim()}${mode}`;
}

/** A formula in the reader's notation (`2W6+3` in German) */
export const localDice = (formula: string, labels: RollLabels) => formula.replace(/(\d*)d(\d+)/g, `$1${labels.dieSymbol}$2`);

export function announce(entry: RollEntry, labels: RollLabels): void {
  const natural = entry.natural === 'critical' ? ` · ${labels.critical}` : entry.natural === 'fumble' ? ` · ${labels.fumble}` : '';
  const message = `${formatMessage(labels.result, { label: entry.label, total: entry.total })} (${rollDetail(entry, labels)})${natural}`;
  showToast(message, entry.natural === 'fumble' ? 'warning' : 'success');
}

export interface Roller {
  mode: RollMode;
  setMode: (mode: RollMode) => void;
  d20: (kind: RollKind, label: string, modifier: number) => RollEntry;
  /** Rolls dice or a fixed amount (`3` for an unarmed strike); null for an invalid formula */
  formula: (kind: RollKind, label: string, formula: string, options?: { critical?: boolean }) => RollEntry | null;
}

export function useRoller(userId: string, source: string, dictionary: TranslationDictionary): Roller {
  const labels = dictionary.characters.rolls;
  const [mode, setMode] = useState<RollMode>('normal');

  const d20 = useCallback(
    (kind: RollKind, label: string, modifier: number) => {
      const result = rollD20(modifier, mode, cryptoRng);
      const entry = pushRoll(userId, {
        kind,
        source,
        label,
        formula: `1d20${modifier === 0 ? '' : modifier > 0 ? `+${modifier}` : modifier}`,
        mode,
        dice: result.rolls,
        modifier,
        total: result.total,
        ...(result.natural === 20 ? { natural: 'critical' as const } : result.natural === 1 ? { natural: 'fumble' as const } : {}),
      });
      announce(entry, labels);
      setMode('normal');
      return entry;
    },
    [mode, userId, source, labels],
  );

  const formula = useCallback(
    (kind: RollKind, label: string, text: string, options: { critical?: boolean } = {}) => {
      const parsed = parseDice(text);
      let entry: RollEntry;
      if (parsed) {
        const result = rollFormula(parsed, cryptoRng, options.critical ?? false);
        entry = pushRoll(userId, {
          kind,
          source,
          label,
          formula: result.formula,
          mode: 'normal',
          dice: result.dice.map((die) => die.value),
          modifier: result.modifier,
          total: result.total,
        });
      } else if (/^\d{1,3}$/.test(text)) {
        const value = Number(text);
        entry = pushRoll(userId, { kind, source, label, formula: text, mode: 'normal', dice: [], modifier: value, total: value });
      } else {
        return null;
      }
      announce(entry, labels);
      return entry;
    },
    [userId, source, labels],
  );

  return useMemo(() => ({ mode, setMode, d20, formula }), [mode, d20, formula]);
}
