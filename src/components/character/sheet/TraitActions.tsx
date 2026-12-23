/**
 * Actions that features, traits and feats give (`action` grants, plan
 * 20261222_plan_assistant_gaps.md, section 4) on the sheet's Actions tab:
 * what each costs and does, its rolls, and a button that spends its uses.
 * While the character fights, they open the encounter's panel instead (S2).
 */
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/encounters';
import '../../../i18n/parts/vocabulary';
import { localDice } from '../../../lib/play/dice';
import { heal, setSpentUses, spentUses, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import type { TraitAction } from '../../../lib/rules/srd521/grantEffects';
import { formatMessage } from '../../../lib/ui/format';
import { useSheetFight } from '../../play/SheetFight';
import type { Roller } from '../../play/useRoller';
import type { RulesLabels } from '../labels';
import '../../../styles/play.css';

interface TraitActionsProps {
  actions: readonly TraitAction[];
  limits?: PlayLimits;
  state?: CharacterPlayState;
  dictionary: TranslationDictionary;
  labels: RulesLabels;
  roller?: Roller;
  heading: string;
  onChange?: (next: CharacterPlayState) => void;
}

export default function TraitActions({ actions, limits, state, dictionary, labels, roller, heading, onChange }: TraitActionsProps) {
  const t = dictionary.characters.sheet.traitActions;
  const fight = dictionary.encounters.attack;
  const words = dictionary.vocabulary;
  const running = useSheetFight();
  if (actions.length === 0) return null;
  const roll = (action: TraitAction, name: string, formula: string) => {
    if (action.does !== 'heal' && action.does !== 'heal-self') {
      roller?.formula('damage', formatMessage(dictionary.characters.play.damageLabel, { weapon: name }), formula);
      return;
    }
    // Healing of the character itself counts at once; asked of the owner when a DM role rolls
    const own = action.does === 'heal-self';
    const entry = roller?.formula('dice', formatMessage(dictionary.characters.equipment.healingRoll, { item: name }), formula, own ? { then: 'heal' } : undefined);
    if (own && entry && state && limits && onChange) onChange(heal(state, limits, entry.total));
  };
  const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));
  const values = (action: TraitAction): string => {
    const dice = action.formula ? localDice(action.formula, dictionary.characters.rolls) : null;
    const heals = action.does === 'heal' || action.does === 'heal-self';
    return [
      fight.economy[action.cost],
      action.attack ? signed(action.attack.bonus) : null,
      action.save ? formatMessage(fight.saveDc, { ability: dictionary.rules.abilities[action.save.ability], dc: action.save.dc }) : null,
      dice ? (heals ? formatMessage(fight.heals, { dice }) : action.damageType ? formatMessage(dictionary.characters.sheet.extraDamageDice, { dice, type: words.damageTypes[action.damageType] }) : dice) : null,
      action.save?.half && dice ? fight.halfOnSuccess : null,
      action.condition ? words.conditions[action.condition] : null,
      ...(action.acts ?? []).map((act) => dictionary.characters.sheet.actions[act].name),
    ]
      .filter(Boolean)
      .join(' · ');
  };
  return (
    <section>
      <h3 className={heading}>{t.heading}</h3>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {actions.map((action) => {
          const name = labels.text(action.name);
          const key = action.use ?? action.counter;
          const use = key ? limits?.uses.find((entry) => entry.key === key) : undefined;
          const left = use && state ? Math.max(0, use.max - spentUses(state, use.key)) : null;
          const { attack, formula } = action;
          return (
            <li key={action.key} className="realm-tile flex flex-col gap-3 p-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-fg">{name}</p>
                <p className="text-xs text-fg-secondary">{values(action)}</p>
                {left !== null && <p className="text-2xs text-fg-muted">{formatMessage(action.does === 'heal-pool' ? fight.featurePoolLeft : fight.featureUsesLeft, { left })}</p>}
              </div>
              <div className="mt-auto flex flex-wrap gap-2">
                {running && (
                  <Button type="button" size="sm" variant="secondary" icon="swords" disabled={left !== null && left < action.spend} title={dictionary.characters.play.inFightHint} onClick={() => running.act({ kind: 'feature', ref: action.key })}>
                    {t.inFight}
                  </Button>
                )}
                {!running && roller && attack && (
                  <Button type="button" size="sm" variant="secondary" icon="swords" onClick={() => roller.d20('attack', formatMessage(dictionary.characters.play.attackLabel, { weapon: name }), attack.bonus)}>
                    {fight.attack}
                  </Button>
                )}
                {!running && roller && formula && (
                  <Button type="button" size="sm" variant="secondary" icon="dices" onClick={() => roll(action, name, formula)}>
                    {t.roll}
                  </Button>
                )}
                {/* The points of a pool are set on its counter above */}
                {!running && use && state && limits && onChange && action.does !== 'heal-pool' && (
                  <Button type="button" size="sm" variant="secondary" icon="check" disabled={left === null || left < action.spend} onClick={() => onChange(setSpentUses(state, limits, use.key, spentUses(state, use.key) + action.spend))}>
                    {t.spend}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
