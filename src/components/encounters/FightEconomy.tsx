/**
 * What a combatant still has this turn (G5; redesign, stage 7): Action, Bonus
 * Action and Reaction as golden dots, used ones as an empty ring with the word
 * struck through, and how far it may move.
 */
import '../../i18n/parts/encounters';
import { ACTION_COSTS } from '../../lib/encounters/events';
import { turnMovement } from '../../lib/encounters/movement';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import Icon from '../base/Icon';
import '../../styles/fight.css';

interface FightEconomyProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  item: Combatant;
  /** Speed of the sheet; without one the movement stays out */
  speed: number | undefined;
  exhaustion: number;
}

export default function FightEconomy({ dictionary, state, item, speed, exhaustion }: FightEconomyProps) {
  const { economy } = dictionary.encounters.attack;
  const movement = turnMovement(state, item, speed, exhaustion);
  return (
    <ul className="realm-economy" aria-label={formatMessage(economy.label, { name: item.name })}>
      {ACTION_COSTS.map((cost) => {
        const used = item.spent.includes(cost);
        return (
          <li key={cost} data-used={used || undefined}>
            <span className="realm-economy__dot" aria-hidden="true" />
            <span className="sr-only">{formatMessage(used ? economy.used : economy.free, { cost: economy[cost] })}</span>
            <span className="realm-economy__word" aria-hidden="true">{cost === 'bonus' ? economy.bonusShort : economy[cost]}</span>
          </li>
        );
      })}
      {movement !== null && (
        <li>
          <Icon name="footprints" />
          <span className="sr-only">{formatMessage(economy.movementLeft, { distance: formatMeasure(movement, 'foot') })}</span>
          <span aria-hidden="true">{formatMeasure(movement, 'foot')}</span>
        </li>
      )}
    </ul>
  );
}
