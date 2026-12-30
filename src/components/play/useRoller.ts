/**
 * Rolling from the interactive sheet: rolls the dice, writes the roll log and
 * shows the result in the card of the page (RollCard) or as a toast. The advantage mode applies to the next d20
 * roll only, then falls back to normal.
 *
 * With `conditions` the character's conditions change their own d20 rolls
 * (src/lib/play/conditions.ts): Exhaustion lowers the result, Advantage and
 * Disadvantage from conditions combine with the chosen mode, and saving
 * throws that fail automatically are not rolled. The toast names why.
 *
 * Inside a `RollStreamProvider` (a character playing in a campaign) every
 * roll also goes to the campaign's dice stream (plan
 * 20261215_plan_play_streams_and_casting.md, phase P2).
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/vocabulary';
import { combinedMode, rollAdjustment, type ActiveCondition, type RollAdjustment } from '../../lib/play/conditions';
import { cryptoRng, parseDice, rollD20, rollFormula, type RollMode } from '../../lib/play/dice';
import type { Ability, Condition, Skill } from '../../lib/srd/schema';
import type { TraitRollMode } from '../../lib/rules/srd521/grantEffects';
import { pushRoll, type RollEntry, type RollKind } from '../../lib/play/rollLog';
import type { RollFollowUp } from '../../lib/play/requests';
import { showRoll, type RollAction, type RollGroup } from '../../lib/play/rollCard';
import { formatMessage } from '../../lib/ui/format';
import { showActionToast, showRollToast } from '../../lib/ui/toast';
import { keptDie, rerollRollOf, type RerollChoice } from '../../lib/play/rerolls';
import type { RerollRoll } from '../../lib/srd/schema';
import { sheetRollAnnouncement, unrolledAnnouncement } from '../../lib/campaign/rollAnnounce';
import { useRollStream } from './RollStream';

type RollLabels = TranslationDictionary['characters']['rolls'];

/** Rolls that nothing is booked by, so they can simply be made once more */
const REPEATABLE: readonly RollKind[] = ['check', 'save', 'skill', 'initiative'];

/** Dice as the player reads them: `12 | 7` for advantage, `3 + 5` for damage */
export function rollDetail(entry: RollEntry, labels: RollLabels): string {
  if (entry.dice.length === 0) return String(entry.total);
  const dice = entry.formula.startsWith('1d20') && entry.dice.length === 2 ? entry.dice.join(' | ') : entry.dice.join(' + ');
  const modifier = entry.modifier === 0 ? '' : entry.modifier > 0 ? `+ ${entry.modifier}` : `- ${Math.abs(entry.modifier)}`;
  const mode = entry.mode === 'advantage' ? ` (${labels.advantage})` : entry.mode === 'disadvantage' ? ` (${labels.disadvantage})` : '';
  return `${formatMessage(labels.detail, { dice, modifier }).trim()}${mode}`;
}

function announce(entry: RollEntry, labels: RollLabels, shared: boolean, note?: string, action?: RollAction, again?: () => void, group?: RollGroup): void {
  showRoll({ entry, shared, ...(note ? { note } : {}), ...(action ? { action } : {}), ...(again ? { again } : {}), ...(group ? { group } : {}) }, () => toastRoll(entry, labels, [group?.part, note].filter(Boolean).join(' · '), action));
}

function toastRoll(entry: RollEntry, labels: RollLabels, note: string, action?: RollAction): void {
  const natural = entry.natural === 'critical' ? ` · ${labels.critical}` : entry.natural === 'fumble' ? ` · ${labels.fumble}` : '';
  const message = `${formatMessage(labels.result, { label: entry.label, total: entry.total })} (${rollDetail(entry, labels)})${natural}${note ? ` · ${note}` : ''}`;
  const tone = entry.natural === 'fumble' ? 'warning' : 'success';
  if (action) showActionToast(message, action, tone);
  else showRollToast(message, tone);
}

/**
 * Homebrew re-rolls of the character's own d20 rolls (M9): the toast of a
 * fitting roll offers the first trait with uses left. On the sheet a
 * `choose` trait keeps the better die, the pick a player makes for an own roll.
 */
export interface SheetRerolls {
  choices: (roll: RerollRoll) => RerollChoice[];
  /** Spends the trait's use; false when none is left */
  spend: (choice: RerollChoice) => boolean;
  /** The trait's name in the reader's language */
  name: (choice: RerollChoice) => string;
}

/** What a d20 roll is for; both kinds count as they fell and are never offered once more */
export interface RollUse {
  /** The play request it answers */
  ask?: string;
  /** Its result is booked at once (a repair, haggling, a save at the end of the day) */
  booked?: true;
}

export interface Roller {
  mode: RollMode;
  setMode: (mode: RollMode) => void;
  /** Null when the roll fails automatically (a condition) and nothing is rolled */
  /** `skill`: the skill of a skill check (homebrew traits may give Advantage on it) */
  d20: (kind: RollKind, label: string, modifier: number, ability?: Ability, skill?: Skill, use?: RollUse) => RollEntry | null;
  /** Rolls dice or a fixed amount (`3` for an unarmed strike); null for an invalid formula */
  /** `percent`: share of the total that counts (worn weapons, phase L); rounded down, at least 1 */
  /** `group`: one of several rolls that show together */
  /** `then`: what the owner's browser does with the result when the roll is asked of them (`heal`: heals by the total) */
  formula: (kind: RollKind, label: string, formula: string, options?: { critical?: boolean; percent?: number; then?: RollFollowUp; group?: RollGroup }) => RollEntry | null;
  /**
   * The rolls go to the owner as requests (DM roles on a player's sheet):
   * results never come back here, so controls whose outcome needs the
   * result (death saves, hit dice, repair checks, the food save) stay off.
   */
  asks?: boolean;
  /** What changes such a d20 roll right now (conditions, Exhaustion, traits), in words */
  changes?: (kind: RollKind, ability?: Ability, skill?: Skill) => string | undefined;
}

/** The character's conditions for their own rolls */
export interface RollConditions {
  active: readonly ActiveCondition[];
  exhaustion: number;
  /** Advantage and Disadvantage from homebrew traits (the sheet's `traits.rollModes`) */
  rollModes?: readonly TraitRollMode[];
}

export function useRoller(userId: string, source: string, dictionary: TranslationDictionary, conditions?: RollConditions, rerolls?: SheetRerolls): Roller {
  const labels = dictionary.characters.rolls;
  const play = dictionary.characters.play;
  const texts = dictionary.characters.conditions;
  const conditionNames = dictionary.vocabulary.conditions;
  const [mode, setMode] = useState<RollMode>('normal');
  const stream = useRollStream();

  const namesOf = useCallback((list: Condition[], trait?: true) => [...list.map((condition) => conditionNames[condition]), ...(trait ? [play.traitReason] : [])].join(', '), [conditionNames, play]);
  const noteOf = useCallback(
    (adjustment: RollAdjustment) =>
      [
        adjustment.advantage.length > 0 || adjustment.traitAdvantage ? formatMessage(play.advantageFrom, { reasons: namesOf(adjustment.advantage, adjustment.traitAdvantage) }) : null,
        adjustment.disadvantage.length > 0 || adjustment.traitDisadvantage ? formatMessage(play.disadvantageFrom, { reasons: namesOf(adjustment.disadvantage, adjustment.traitDisadvantage) }) : null,
        adjustment.modifier !== 0 ? formatMessage(texts.exhaustionNote, { value: adjustment.modifier }) : null,
      ]
        .filter(Boolean)
        .join(' · '),
    [namesOf, play, texts],
  );
  const changes = useCallback(
    (kind: RollKind, ability?: Ability, skill?: Skill): string | undefined => {
      if (!conditions) return undefined;
      const adjustment = rollAdjustment(conditions.active, conditions.exhaustion, kind, ability, conditions.rollModes, skill);
      return (adjustment.autoFail.length > 0 ? formatMessage(texts.failsFrom, { reasons: namesOf(adjustment.autoFail) }) : noteOf(adjustment)) || undefined;
    },
    [conditions, namesOf, noteOf, texts],
  );

  /** Rolling once more counts what is so then, not what was so at the first roll */
  const latest = useRef<Roller['d20'] | null>(null);
  const d20 = useCallback(
    (kind: RollKind, label: string, base: number, ability?: Ability, skill?: Skill, use: RollUse = {}): RollEntry | null => {
      const { ask, booked } = use;
      const adjustment: RollAdjustment = conditions
        ? rollAdjustment(conditions.active, conditions.exhaustion, kind, ability, conditions.rollModes, skill)
        : { modifier: 0, advantage: [], disadvantage: [], autoFail: [] };
      if (adjustment.autoFail.length > 0) {
        showRollToast(formatMessage(texts.autoFail, { label, reasons: namesOf(adjustment.autoFail) }), 'warning');
        if (ask) stream?.(unrolledAnnouncement(ask, label, adjustment.autoFail));
        setMode('normal');
        return null;
      }
      const rollMode = combinedMode(mode, adjustment);
      const modifier = base + adjustment.modifier;
      const note = noteOf(adjustment);
      const result = rollD20(modifier, rollMode, cryptoRng);
      const entry = pushRoll(userId, {
        kind,
        source,
        label,
        formula: `1d20${modifier === 0 ? '' : modifier > 0 ? `+${modifier}` : modifier}`,
        mode: rollMode,
        dice: result.rolls,
        modifier,
        total: result.total,
        ...(result.natural === 20 ? { natural: 'critical' as const } : result.natural === 1 ? { natural: 'fumble' as const } : {}),
      });
      const rerollKind = rerollRollOf(kind);
      const choice = rerollKind && rerolls ? rerolls.choices(rerollKind)[0] : undefined;
      const reroll =
        choice && rerolls
          ? {
              label: formatMessage(labels.reroll, { trait: rerolls.name(choice), left: choice.left }),
              run: () => {
                if (!rerolls.spend(choice)) {
                  showRollToast(formatMessage(labels.rerollSpent, { trait: rerolls.name(choice) }), 'warning');
                  return;
                }
                const die = cryptoRng(20);
                const old = result.natural;
                const kept = keptDie(choice.trait.keep === 'choose' ? 'better' : choice.trait.keep, 'own', old, die) === 'new' ? die : old;
                const again = pushRoll(userId, {
                  kind,
                  source,
                  label: formatMessage(labels.rerolled, { label }),
                  formula: entry.formula,
                  mode: 'normal',
                  dice: [kept],
                  modifier,
                  total: kept + modifier,
                  ...(kept === 20 ? { natural: 'critical' as const } : kept === 1 ? { natural: 'fumble' as const } : {}),
                });
                announce(again, labels, stream !== null, formatMessage(labels.rerollNote, { old, die, kept }));
                stream?.(sheetRollAnnouncement(again, ask));
              },
            }
          : undefined;
      announce(entry, labels, stream !== null, note || undefined, reroll, !ask && !booked && REPEATABLE.includes(kind) ? () => void latest.current?.(kind, label, base, ability, skill) : undefined);
      stream?.(sheetRollAnnouncement(entry, ask));
      setMode('normal');
      return entry;
    },
    [mode, userId, source, labels, conditions, namesOf, noteOf, texts, stream, rerolls],
  );

  latest.current = d20;

  const formula = useCallback(
    (kind: RollKind, label: string, text: string, options: { critical?: boolean; percent?: number; group?: RollGroup } = {}) => {
      const parsed = parseDice(text);
      const percent = options.percent !== undefined && options.percent < 100 ? Math.max(0, options.percent) : null;
      const scaled = (total: number) => (percent === null ? total : Math.max(1, Math.floor((total * percent) / 100)));
      const suffix = percent === null ? '' : ` ×${percent}%`;
      const part = options.group?.part ? { part: options.group.part } : {};
      let entry: RollEntry;
      if (parsed) {
        const result = rollFormula(parsed, cryptoRng, options.critical ?? false);
        entry = pushRoll(userId, {
          kind,
          source,
          label,
          ...part,
          formula: `${result.formula}${suffix}`,
          mode: 'normal',
          dice: result.dice.map((die) => die.value),
          modifier: result.modifier,
          total: scaled(result.total),
        });
      } else if (/^\d{1,3}$/.test(text)) {
        const value = Number(text);
        entry = pushRoll(userId, { kind, source, label, ...part, formula: `${text}${suffix}`, mode: 'normal', dice: [], modifier: value, total: scaled(value) });
      } else {
        return null;
      }
      // A damage roll may be re-rolled whole by a homebrew trait (M9); the higher total counts unless the trait keeps the new one
      const choice = kind === 'damage' && parsed && rerolls ? rerolls.choices('damage')[0] : undefined;
      /** With `left` uses; rolls that show together share them */
      const offer = (left: number): RollAction | undefined => {
        if (!choice || !parsed || !rerolls || left < 1) return undefined;
        const trait = rerolls.name(choice);
        return {
          label: formatMessage(labels.reroll, { trait, left }),
          spent: () => offer(left - 1),
          run: () => {
            if (!rerolls.spend(choice)) {
              showRollToast(formatMessage(labels.rerollSpent, { trait }), 'warning');
              return;
            }
            const fresh = rollFormula(parsed, cryptoRng, options.critical ?? false);
            const total = scaled(fresh.total);
            const kept = keptDie(choice.trait.keep === 'choose' ? 'better' : choice.trait.keep, 'own', entry.total, total) === 'new' ? total : entry.total;
            const again = pushRoll(userId, {
              kind,
              source,
              label: formatMessage(labels.rerolled, { label }),
              ...part,
              formula: entry.formula,
              mode: 'normal',
              dice: kept === total ? fresh.dice.map((die) => die.value) : entry.dice,
              modifier: entry.modifier,
              total: kept,
            });
            announce(again, labels, stream !== null, formatMessage(labels.rerollDamageNote, { old: entry.total, total, kept }), undefined, undefined, options.group && { ...options.group, replaces: entry.id });
            stream?.(sheetRollAnnouncement(again));
          },
        };
      };
      announce(entry, labels, stream !== null, undefined, choice && offer(choice.left), undefined, options.group);
      stream?.(sheetRollAnnouncement(entry));
      return entry;
    },
    [userId, source, labels, stream, rerolls],
  );

  return useMemo(() => ({ mode, setMode, d20, formula, changes }), [mode, d20, formula, changes]);
}
