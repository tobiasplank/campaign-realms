/**
 * Ability scores (SRD "Generate Your Ability Scores"): standard array, point
 * buy, 4d6 drop lowest or scores typed in (characters brought along), then
 * the background increases (+2/+1 or +1/+1/+1). The class suggestion is
 * applied when a method is chosen. Method and increases carry the anchors the
 * checklist and "Next" jump to.
 */
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import SelectField from '../../base/SelectField';
import NumberStepper from '../../base/NumberStepper';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { formatMessage } from '../../../lib/ui/format';
import { ABILITIES, type Ability } from '../../../lib/srd/schema';
import {
  abilityModifier,
  POINT_BUY_BUDGET,
  POINT_BUY_COST,
  pointBuyCost,
  rolledScore,
  SCORE_MAX,
  SCORE_MIN,
  STANDARD_ARRAY,
  startingAbilityScores,
  startingIncreases,
} from '../../../lib/rules/srd521/abilities';
import { ABILITY_METHODS, type AbilityMethod, type AbilityScores, type CharacterBuild } from '../../../lib/rules/srd521/types';
import { ChoiceHead, ChoiceList, ChoiceRow } from './choice';
import type { StepProps } from './types';
import IncreasePicker from '../IncreasePicker';
import { ABILITY_METHOD_ANCHOR, BACKGROUND_INCREASES_ANCHOR } from '../../../lib/characters/wizardChecklist';
import { useRollStream } from '../../play/RollStream';

const DEFAULT_SUGGESTION: AbilityScores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
const POINT_BUY_MIN = 8;
const POINT_BUY_MAX = 15;

const rollD6 = () => {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] % 6) + 1;
};

/** Abilities ordered by the class suggestion, highest first */
function priority(suggestion: AbilityScores): Ability[] {
  return [...ABILITIES].sort((a, b) => suggestion[b] - suggestion[a]);
}

/** Assigns scores (any order) to abilities by the class priority */
function assignByPriority(scores: number[], suggestion: AbilityScores): AbilityScores {
  const sorted = [...scores].sort((a, b) => b - a);
  const result = { ...DEFAULT_SUGGESTION };
  priority(suggestion).forEach((ability, index) => (result[ability] = sorted[index]));
  return result;
}

/** Sets `ability` to `value` and gives its old value to the ability that held `value` */
function swapAssign(base: AbilityScores, ability: Ability, value: number): AbilityScores {
  const holder = ABILITIES.find((candidate) => candidate !== ability && base[candidate] === value);
  const next = { ...base, [ability]: value };
  if (holder) next[holder] = base[ability];
  return next;
}

/** The highest score the points left still pay for */
function affordable(base: number, left: number): number {
  let score = base;
  while (score < POINT_BUY_MAX && POINT_BUY_COST[score + 1] - POINT_BUY_COST[base] <= left) score += 1;
  return score;
}

export default function StepAbilities({
  data,
  update,
  resolved,
  labels,
  t: tw,
  methods = ABILITY_METHODS,
  open,
}: StepProps & {
  /** Methods the campaign allows (all outside a campaign) */
  methods?: readonly AbilityMethod[];
  /** Which parts the rules engine still reports open (from the wizard's checklist) */
  open: { method: boolean; increases: boolean };
}) {
  const t = tw.abilitiesStep;
  const build = data.build;
  const suggestion = (resolved.classEntry?.data.standardArray as AbilityScores | undefined) ?? DEFAULT_SUGGESTION;
  const abilities = build.abilities;
  const method: AbilityMethod = abilities?.method ?? 'standard-array';

  const stream = useRollStream();
  const setAbilities = (value: CharacterBuild['abilities']) => update({ build: { ...build, abilities: value } });

  const chooseMethod = (next: AbilityMethod) => {
    if (abilities && next === abilities.method) return;
    if (next === 'standard-array') setAbilities({ method: next, base: { ...suggestion } });
    else if (next === 'point-buy') setAbilities({ method: next, base: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } });
    else if (next === 'manual') setAbilities({ method: next, base: { ...(abilities?.base ?? suggestion) } });
    else roll();
  };

  const roll = () => {
    const rolls = ABILITIES.map(() => [rollD6(), rollD6(), rollD6(), rollD6()]);
    const scores = rolls.map((dice) => rolledScore(dice) ?? 3);
    setAbilities({ method: 'rolled', base: assignByPriority(scores, suggestion), rolls });
    stream?.({ occasion: { kind: 'ability-scores' }, formula: '4d6', dice: rolls });
  };

  const pool: number[] =
    method === 'standard-array'
      ? [...STANDARD_ARRAY]
      : method === 'rolled' && abilities?.rolls
        ? abilities.rolls.map((dice) => rolledScore(dice) ?? 3)
        : [];
  const poolOptions = [...new Set(pool)].sort((a, b) => b - a).map((value) => ({ value: String(value), label: String(value) }));
  const spent = abilities?.method === 'point-buy' ? pointBuyCost(abilities.base) : null;

  // Where the increases come from: the background, the species itself, or the typed scores hold them
  const increases = startingIncreases(resolved);
  const starting = startingAbilityScores(resolved);

  // Background increases
  const allowed = resolved.background?.data.abilityScores ?? [];
  const bonus = increases === 'background' ? build.backgroundBonus : {};
  const setBonus = (value: CharacterBuild['backgroundBonus']) => update({ build: { ...build, backgroundBonus: value } });

  // Each score keeps the dice it was rolled with
  const left = method === 'rolled' ? [...(abilities?.rolls ?? [])] : [];
  const diceOf = new Map(
    ABILITIES.map((ability) => {
      const at = left.findIndex((dice) => (rolledScore(dice) ?? 3) === abilities?.base[ability]);
      return [ability, at < 0 ? [] : left.splice(at, 1)[0]] as const;
    }),
  );
  const setScore = (ability: Ability, value: number) => abilities && setAbilities({ ...abilities, base: { ...abilities.base, [ability]: value } });

  return (
    <div className="space-y-8">
      <WizardStepHeader title={t.title} description={t.text} />

      <section id={ABILITY_METHOD_ANCHOR} data-open-choice={open.method ? 'true' : undefined} className="scroll-mt-24">
        <ChoiceList label={t.method} role="radio" columns={methods.length > 1 ? 'wide' : undefined}>
          {methods.map((value) => (
            <ChoiceRow key={value} role="radio" title={t.methods[value]} text={t.methodHints[value]} checked={abilities !== null && method === value} onSelect={() => chooseMethod(value)} />
          ))}
        </ChoiceList>
      </section>

      {abilities && (
        <section className="space-y-3" aria-label={t.scores}>
          <ChoiceHead title={t.scores}>
            {method === 'rolled' ? (
              <Button size="sm" icon="dices" onClick={roll}>
                {t.reroll}
              </Button>
            ) : method === 'point-buy' && spent !== null ? (
              <span className="text-sm text-fg" aria-live="polite">
                {formatMessage(t.pointsLeft, { points: POINT_BUY_BUDGET - spent })}
              </span>
            ) : null}
          </ChoiceHead>
          <ul className="realm-surface realm-list-rule px-4">
            {ABILITIES.map((ability) => {
              const name = labels.ability(ability);
              const base = abilities.base[ability];
              const final = starting[ability];
              const more = final - base;
              const other = more - (bonus[ability] ?? 0);
              const dice = diceOf.get(ability) ?? [];
              const lowest = dice.indexOf(Math.min(...dice));
              return (
                <li key={ability} className="realm-choice-score">
                  <span className="realm-choice-score__name">
                    <span className="text-sm font-semibold text-fg">{name}</span>
                    {dice.length > 0 && (
                      <span className="realm-choice-score__dice" role="img" aria-label={formatMessage(t.diceOf, { values: dice.join(', ') })}>
                        {dice.map((value, index) => (
                          <span key={index} className="realm-choice-die" data-out={index === lowest || undefined}>
                            {value}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                  {method === 'point-buy' || method === 'manual' ? (
                    <NumberStepper
                      label={name}
                      decreaseLabel={formatMessage(t.decrease, { ability: name })}
                      increaseLabel={formatMessage(t.increase, { ability: name })}
                      value={base}
                      min={method === 'manual' ? SCORE_MIN : POINT_BUY_MIN}
                      max={method === 'manual' ? SCORE_MAX : affordable(base, POINT_BUY_BUDGET - (spent ?? POINT_BUY_BUDGET))}
                      typeable={method === 'manual'}
                      onChange={(value) => setScore(ability, value)}
                    />
                  ) : (
                    <SelectField label={name} hideLabel value={String(base)} options={poolOptions} onChange={(value) => setAbilities({ ...abilities, base: swapAssign(abilities.base, ability, Number(value)) })} />
                  )}
                  <span className="realm-choice-score__more">
                    {more > 0 && (
                      <>
                        <span aria-hidden="true">+{more}</span>
                        <span className="sr-only">
                          {bonus[ability] ? formatMessage(t.increased, { value: bonus[ability] }) : ''} {other > 0 ? formatMessage(t.increasedOther, { value: other }) : ''}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="realm-choice-score__end">
                    <span className="sr-only">{t.final} </span>
                    {final} <small>{labels.modifier(abilityModifier(final))}</small>
                  </span>
                </li>
              );
            })}
          </ul>
          {method === 'manual' ? (
            <>
              <Checkbox
                checked={abilities.final === true}
                label={t.finalToggle}
                description={t.finalToggleHint}
                onChange={(final) => setAbilities({ method: 'manual', base: abilities.base, ...(final ? { final: true } : {}) })}
              />
              {!abilities.final && <p className="text-xs text-fg-secondary">{t.manualHint}</p>}
            </>
          ) : (
            method !== 'point-buy' && (
              <div className="flex flex-wrap items-center justify-between gap-x-4">
                <p className="text-xs text-fg-secondary">{t.swapHint}</p>
                <Button size="sm" icon="sparkles" onClick={() => setAbilities({ ...abilities, base: assignByPriority(Object.values(abilities.base), suggestion) })}>
                  {t.suggestion}
                </Button>
              </div>
            )
          )}
        </section>
      )}

      <section id={BACKGROUND_INCREASES_ANCHOR} data-open-choice={open.increases ? 'true' : undefined} aria-label={t.bonusTitle} className="space-y-3 scroll-mt-24">
        <ChoiceHead title={t.bonusTitle} />
        {increases !== 'background' || allowed.length === 0 ? (
          <p className="text-sm text-fg-secondary">{increases === 'final' ? t.finalNote : increases === 'background' ? t.noBackground : t.speciesNote}</p>
        ) : (
          <>
            <p className="text-sm text-fg-secondary">{formatMessage(t.bonusText, { abilities: allowed.map(labels.ability).join(', ') })}</p>
            <IncreasePicker allowed={allowed} value={bonus} base={abilities?.base ?? null} labels={labels} t={t} onChange={setBonus} />
          </>
        )}
      </section>
    </div>
  );
}
