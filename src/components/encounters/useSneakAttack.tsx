/**
 * Sneak Attack beside an attack of the fight (session feedback of
 * 2026-12-29): a box above the button, ticked by itself when the attack has
 * Advantage or an ally is known to stand beside the target. Used by the
 * action panel and by attacks in a pursuit. Rules: sneakAttack.ts.
 */
import { useState, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import type { AttackMode, AttackOption } from '../../lib/encounters/events';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { sneakStanding, sneakWeapon, withSneak } from '../../lib/encounters/sneakAttack';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { localDice } from '../../lib/play/dice';
import { sneakOf } from '../../lib/play/sneakAttack';
import { localize } from '../../lib/srd/content';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import Checkbox from '../base/Checkbox';

interface SneakInput {
  dictionary: TranslationDictionary;
  lang: string;
  state: EncounterState;
  actor: Combatant | undefined;
  sheet: DerivedSheet | undefined;
  /** Name of the weapon's attack option, without what the panel adds to it; null for everything else */
  weapon: string | null;
  targets: readonly string[];
  mode: AttackMode;
}

/** `box` for the panel, and `add`, which puts the dice on the attack when they count */
export function useSneakAttack({ dictionary, lang, state, actor, sheet, weapon, targets, mode }: SneakInput): { box: ReactNode; add: (option: AttackOption) => AttackOption } {
  const t = dictionary.encounters.attack;
  // The tick belongs to exactly this attack; the next one starts anew
  const key = [actor?.pid, state.turnSeq, state.attacks.findLast((record) => record.pid === actor?.pid)?.seq, weapon, targets.join(','), mode].join('|');
  const [chosen, setChosen] = useState<{ key: string; on: boolean } | null>(null);
  const none = { box: null, add: (option: AttackOption) => option };
  if (!actor || !sheet || weapon === null) return none;
  const own = sneakOf(sheet.sheet, sheet.content);
  const sneak = own && { name: localize(own.name, lang), dice: own.dice };
  if (!sneak || !sneakWeapon(weapon, sheet.sheet, sheet.content, lang, t.offHandName)) return none;
  const standing = sneakStanding(state, actor, targets, mode, sneak);
  const open = standing === 'advantage' || standing === 'ally' || standing === 'ask';
  const on = open && (chosen?.key === key ? chosen.on : standing !== 'ask');
  return {
    box: (
      <Checkbox
        checked={on}
        disabled={!open}
        onChange={(next) => setChosen({ key, on: next })}
        label={formatMessage(t.sneak.label, { name: sneak.name, dice: localDice(sneak.dice, dictionary.characters.rolls) })}
        description={formatMessage(t.sneak[standing], { distance: formatMeasure(5, 'foot', lang) })}
      />
    ),
    add: (option) => (on ? withSneak(option, sneak, t.featureAttackName) : option),
  };
}
