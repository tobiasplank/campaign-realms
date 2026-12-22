/**
 * Ability scores (SRD "Generate Your Ability Scores"): standard array, point
 * buy, 4d6 drop lowest or scores typed in (characters brought along), then the background increases (+2/+1 or +1/+1/+1).
 * The class suggestion is applied when a method is chosen. The increases
 * are a choice card of their own above the score table (S5), marked open
 * while the rules engine reports them open; both carry anchors the
 * checklist and "Next" jump to.
 */
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import Tag from '../../base/Tag';
import SegmentedControl from '../../base/SegmentedControl';
import NumberStepper from '../../base/NumberStepper';
import OptionCard from '../../base/OptionCard';
import type { IconName } from '../../base/Icon';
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
import type { StepProps } from './types';
import { ABILITY_METHOD_ANCHOR, BACKGROUND_INCREASES_ANCHOR } from '../../../lib/characters/wizardChecklist';
import { useRollStream } from '../../play/RollStream';

const DEFAULT_SUGGESTION: AbilityScores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
const POINT_BUY_MIN = 8;
const POINT_BUY_MAX = 15;
const METHOD_ICONS: Record<AbilityMethod, IconName> = { 'standard-array': 'list-ordered', 'point-buy': 'calculator', rolled: 'dices', manual: 'pencil' };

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
  const poolOptions = [...new Set(pool)].sort((a, b) => b - a).map((value) => ({ value, label: String(value) }));
  const spent = abilities?.method === 'point-buy' ? pointBuyCost(abilities.base) : null;

  // Where the increases come from: the background, the species itself, or the typed scores hold them
  const increases = startingIncreases(resolved);
  const starting = startingAbilityScores(resolved);

  // Background increases
  const allowed = resolved.background?.data.abilityScores ?? [];
  const bonus = increases === 'background' ? build.backgroundBonus : {};
  const bonusMode: 'split' | 'even' = Object.values(bonus).includes(2) || allowed.length < 3 ? 'split' : 'even';
  const plusTwo = allowed.find((ability) => bonus[ability] === 2) ?? null;
  const plusOne = bonusMode === 'split' ? (allowed.find((ability) => bonus[ability] === 1) ?? null) : null;
  const setBonus = (value: CharacterBuild['backgroundBonus']) => update({ build: { ...build, backgroundBonus: value } });
  const setSplit = (two: Ability | null, one: Ability | null) => {
    const value: CharacterBuild['backgroundBonus'] = {};
    if (two) value[two] = 2;
    if (one && one !== two) value[one] = 1;
    setBonus(value);
  };
  const abilityOptions = allowed.map((ability) => ({ value: ability, label: labels.abilityShort(ability) }));

  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.title} description={t.text} />

      {/* Methods as explained cards instead of bare labels (feedback 3.1). */}
      <div id={ABILITY_METHOD_ANCHOR} data-open-choice={open.method ? 'true' : undefined} className="space-y-3 scroll-mt-24">
        <span id="ability-method-label" className="flex items-center gap-2 text-xs font-semibold text-fg-secondary">
          {t.method}
          {open.method && <Tag variant="warning">{t.open}</Tag>}
        </span>
        <div role="radiogroup" aria-labelledby="ability-method-label" className={`grid gap-3 ${methods.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          {methods.map((value) => (
            <OptionCard
              key={value}
              title={t.methods[value]}
              icon={METHOD_ICONS[value]}
              description={t.methodHints[value]}
              checked={abilities !== null && method === value}
              onSelect={() => chooseMethod(value)}
            />
          ))}
        </div>
      </div>

      <section
        id={BACKGROUND_INCREASES_ANCHOR}
        data-open-choice={open.increases ? 'true' : undefined}
        aria-labelledby="background-increases-title"
        className={`space-y-3 rounded-xl border p-4 scroll-mt-24 ${open.increases ? 'border-warning-line bg-warning-surface' : 'border-line-subtle bg-surface'}`}
      >
        <h3 id="background-increases-title" className="flex flex-wrap items-center gap-2 font-serif font-bold text-heading">
          {t.bonusTitle}
          {open.increases && <Tag variant="warning">{t.open}</Tag>}
        </h3>
        {increases !== 'background' ? (
          <p className="text-xs text-fg-muted">{increases === 'final' ? t.finalNote : t.speciesNote}</p>
        ) : allowed.length === 0 ? (
          <p className="text-xs text-fg-muted">{t.noBackground}</p>
        ) : (
          <>
            <p className="text-xs text-fg-muted">
              {formatMessage(t.bonusText, { abilities: allowed.map(labels.ability).join(', ') })}
            </p>
            <SegmentedControl
              label={t.bonusTitle}
              value={Object.keys(bonus).length === 0 ? null : bonusMode}
              onChange={(mode) =>
                mode === 'even' ? setBonus(Object.fromEntries(allowed.map((ability) => [ability, 1]))) : setSplit(allowed[0], allowed[1])
              }
              options={[
                { value: 'split' as const, label: t.bonusModes.split },
                ...(allowed.length >= 3 ? [{ value: 'even' as const, label: t.bonusModes.even }] : []),
              ]}
            />
            {bonusMode === 'split' && Object.keys(bonus).length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-fg-secondary">{t.plusTwo}</span>
                  <SegmentedControl
                    label={t.plusTwo}
                    value={plusTwo}
                    onChange={(value) => setSplit(value, value === plusOne ? plusTwo : plusOne)}
                    options={abilityOptions}
                  />
                </div>
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-fg-secondary">{t.plusOne}</span>
                  <SegmentedControl
                    label={t.plusOne}
                    value={plusOne}
                    onChange={(value) => setSplit(value === plusTwo ? plusOne : plusTwo, value)}
                    options={abilityOptions}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {method === 'rolled' && abilities?.rolls && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-fg-muted">{formatMessage(t.rolled, { values: pool.join(', ') })}</span>
          <Button variant="ghost" size="sm" icon="dices" onClick={roll}>
            {t.reroll}
          </Button>
        </div>
      )}
      {method === 'point-buy' && spent !== null && (
        <p className="text-xs text-fg-muted" aria-live="polite">
          {formatMessage(t.pointsLeft, { points: POINT_BUY_BUDGET - spent })}
        </p>
      )}
      {method === 'manual' && abilities && (
        <div className="space-y-2">
          <Checkbox
            checked={abilities.final === true}
            label={t.finalToggle}
            description={t.finalToggleHint}
            onChange={(final) => setAbilities({ method: 'manual', base: abilities.base, ...(final ? { final: true } : {}) })}
          />
          {!abilities.final && <p className="text-xs text-fg-muted">{t.manualHint}</p>}
        </div>
      )}
      {abilities && method !== 'point-buy' && method !== 'manual' && (
        <Button variant="ghost" size="sm" icon="sparkles" onClick={() => setAbilities({ ...abilities, base: assignByPriority(Object.values(abilities.base), suggestion) })}>
          {t.suggestion}
        </Button>
      )}

      {abilities && (
        <div className="divide-y divide-line-subtle border border-line-subtle rounded-xl bg-surface-sunken/40">
          {ABILITIES.map((ability) => {
            const base = abilities.base[ability];
            const final = starting[ability];
            const other = final - base - (bonus[ability] ?? 0);
            return (
              <div key={ability} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-28 text-sm font-semibold text-fg">{labels.ability(ability)}</span>
                {method === 'point-buy' ? (
                  <span className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="minus"
                      aria-label={formatMessage(t.decrease, { ability: labels.ability(ability) })}
                      disabled={base <= POINT_BUY_MIN}
                      onClick={() => setAbilities({ ...abilities, base: { ...abilities.base, [ability]: base - 1 } })}
                    />
                    <span className="w-8 text-center font-mono text-sm text-fg">{base}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="plus"
                      aria-label={formatMessage(t.increase, { ability: labels.ability(ability) })}
                      disabled={
                        base >= POINT_BUY_MAX ||
                        spent === null ||
                        spent - POINT_BUY_COST[base] + POINT_BUY_COST[base + 1] > POINT_BUY_BUDGET
                      }
                      onClick={() => setAbilities({ ...abilities, base: { ...abilities.base, [ability]: base + 1 } })}
                    />
                  </span>
                ) : method === 'manual' ? (
                  <NumberStepper
                    label={labels.ability(ability)}
                    decreaseLabel={formatMessage(t.decrease, { ability: labels.ability(ability) })}
                    increaseLabel={formatMessage(t.increase, { ability: labels.ability(ability) })}
                    value={base}
                    min={SCORE_MIN}
                    max={SCORE_MAX}
                    typeable
                    onChange={(value) => setAbilities({ ...abilities, base: { ...abilities.base, [ability]: value } })}
                  />
                ) : (
                  <SegmentedControl
                    label={labels.ability(ability)}
                    value={base}
                    onChange={(value) => setAbilities({ ...abilities, base: swapAssign(abilities.base, ability, value) })}
                    options={poolOptions}
                  />
                )}
                <span className="text-xs text-fg-muted">
                  {bonus[ability] ? <span className="mr-2 font-semibold text-accent">{formatMessage(t.increased, { value: bonus[ability] })}</span> : null}
                  {other > 0 ? <span className="mr-2 font-semibold text-accent">{formatMessage(t.increasedOther, { value: other })}</span> : null}
                  {t.final} <span className="font-mono font-semibold text-fg">{final}</span> ({labels.modifier(abilityModifier(final))})
                </span>
              </div>
            );
          })}
        </div>
      )}

    </div>
  );
}
