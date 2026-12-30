/**
 * The roller of an own character with what its play state adds: conditions,
 * Exhaustion and homebrew re-rolls. The sheet and the rolls DM roles ask for
 * on other pages roll the same way.
 */
import { useMemo, useRef } from 'react';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { activeConditions } from '../../lib/play/conditions';
import { rerollChoices, spendReroll } from '../../lib/play/rerolls';
import { isDying, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import type { CharacterSheet } from '../../lib/rules/srd521/types';
import { localize } from '../../lib/srd/content';
import type { PlayStateStore } from './usePlayState';
import { useRoller, type RollConditions, type Roller, type SheetRerolls } from './useRoller';

interface OwnRollerOptions {
  userId: string;
  name: string;
  lang: Locale;
  dictionary: TranslationDictionary;
  sheet: CharacterSheet;
  state: CharacterPlayState;
  limits: PlayLimits;
  update: PlayStateStore['update'];
  /** Without the right to store, no re-roll is offered */
  writable: boolean;
}

export function useOwnRoller({ userId, name, lang, dictionary, sheet, state, limits, update, writable }: OwnRollerOptions): { roller: Roller; conditions: RollConditions } {
  const zeroHp = isDying(state, limits);
  const conditions = useMemo<RollConditions>(
    () => ({
      active: activeConditions(state.conditions ?? [], state.exhaustion ?? 0, zeroHp),
      exhaustion: state.exhaustion ?? 0,
      ...(sheet.traits ? { rollModes: sheet.traits.rollModes } : {}),
    }),
    [state.conditions, state.exhaustion, zeroHp, sheet.traits],
  );
  // Re-rolls spend from the play state as it is when the toast's button is pressed (M9)
  const latest = useRef({ state, update });
  latest.current = { state, update };
  const rerolls = useMemo<SheetRerolls | undefined>(() => {
    const traits = sheet.traits?.rerolls ?? [];
    if (traits.length === 0 || !writable) return undefined;
    return {
      choices: (roll) => rerollChoices(traits, latest.current.state, limits, roll, 'own'),
      spend: (choice) => {
        const next = spendReroll(latest.current.state, limits, choice.trait);
        if (next) latest.current.update(next);
        return !!next;
      },
      name: (choice) => localize(choice.trait.name, lang, ['en']),
    };
  }, [sheet.traits, limits, lang, writable]);
  return { roller: useRoller(userId, name, dictionary, conditions, rerolls), conditions };
}
