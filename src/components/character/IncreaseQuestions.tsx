/**
 * Asks which score rises instead: one question for every increase of the
 * background that has to move, with the scores before and after. Two or
 * three abilities rising is only a question when the whole choice is made
 * anew; where one way is left, it is shown instead of asked.
 */
import { useId } from 'react';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../styles/sheet.css';
import { ABILITY_MAXIMUM } from '../../lib/rules/srd521/abilities';
import { NO_PICKS, openIncreases, type Increases } from '../../lib/rules/srd521/increases';
import type { Ability } from '../../lib/srd/vocabulary';
import { formatMessage } from '../../lib/ui/format';
import type { RulesLabels } from './labels';
import type { IncreaseQuestion } from './useIncreases';

interface IncreaseQuestionsProps {
  question: IncreaseQuestion;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function IncreaseQuestions({ question, labels, dictionary, lang }: IncreaseQuestionsProps) {
  const t = dictionary.characters.increases;
  const id = useId();
  const { repair, allowed, room, shapes, way, stuck, picks, setPicks, scoresWith, drops } = question;
  const open = openIncreases(repair, picks.even);
  const before = scoresWith(repair.kept);
  const pick = (index: number, ability: Ability) => setPicks({ ...picks, abilities: open.map((_, at) => (at === index ? ability : (picks.abilities[at] ?? null))) });

  const ask = (points: number, index: number) => {
    // What rises already, apart from this question
    const others: Increases = { ...repair.kept };
    for (const [at, ability] of picks.abilities.entries()) if (ability && at !== index && open[at]) others[ability] = open[at];
    return (
      <div key={index} className="space-y-2">
        <p id={`${id}-${index}`} className="text-sm font-semibold text-fg">
          {formatMessage(repair.misfits.length > 0 ? t.questionInstead : t.question, { points })}
        </p>
        <div role="radiogroup" aria-labelledby={`${id}-${index}`} className="space-y-2">
          {allowed.map((ability) => {
            const name = labels.ability(ability);
            const rises = others[ability];
            const full = room[ability] < points;
            const checked = picks.abilities[index] === ability;
            const after = before && !rises && !full ? scoresWith({ ...repair.kept, [ability]: points }) : null;
            const reason = rises ? formatMessage(t.taken, { points: rises }) : full ? formatMessage(t.full, { max: ABILITY_MAXIMUM }) : null;
            return (
              <button
                key={ability}
                type="button"
                role="radio"
                className="realm-pick-row"
                aria-checked={checked}
                disabled={reason !== null}
                aria-label={before && after ? formatMessage(t.option, { ability: name, before: before[ability], after: after[ability] }) : undefined}
                onClick={() => pick(index, ability)}
              >
                <span className="realm-pick-row__dot" aria-hidden="true" />
                <span className="font-medium">{name}</span>
                <span className="ml-auto flex items-center gap-1.5 text-fg-secondary">
                  {reason ??
                    (before && after && (
                      <>
                        {before[ability]}
                        <Icon name="arrow-right" className="text-fg-muted" />
                        <strong className="text-base text-heading">{after[ability]}</strong>
                      </>
                    ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  if (stuck) return <p className="text-sm text-fg">{stuck.later ? t.stuckLater : t.stuckScores}</p>;

  return (
    <div className="space-y-4">
      {repair.whole && allowed.length >= 3 && (
        <SegmentedControl<'split' | 'even'>
          label={t.shape}
          value={picks.even ? 'even' : 'split'}
          onChange={(shape) => setPicks({ ...NO_PICKS, even: shape === 'even' })}
          options={[
            { value: 'split', label: t.shapes.split, disabled: !shapes.split },
            { value: 'even', label: t.shapes.even, disabled: !shapes.even },
          ]}
        />
      )}
      {way === null
        ? open.map(ask)
        : !repair.whole && (
            <p className="text-sm text-fg">
              {formatMessage(way.length > 1 ? t.onlySeveral : t.onlyOne, {
                increases: new Intl.ListFormat(lang).format(way.map((ability, index) => formatMessage(t.byPoints, { ability: labels.ability(ability), points: open[index] }))),
              })}
            </p>
          )}
      {drops.length > 0 && <p className="text-xs text-fg-muted">{drops.map(({ ability, before: from, after }) => formatMessage(t.drops, { ability: labels.ability(ability), before: from, after })).join(' ')}</p>}
    </div>
  );
}
