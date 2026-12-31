/**
 * Content-choice steps of the character wizard: class (with starting level,
 * further classes and hit points), subclass, class options, spells, background, species and
 * languages. Choosing a new class, background or species drops the picks
 * that belonged to the previous one; changing the level drops picks of
 * slots the new level doesn't have.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import { later } from '../../base/Later';
import NumberStepper from '../../base/NumberStepper';
import ArtPicture from '../../base/ArtPicture';
import { entryArt, speciesPortraits } from '../../../lib/art';
import { WizardSearchHit } from '../../base/wizard/WizardSearch';
import SegmentedControl from '../../base/SegmentedControl';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import Alert from '../../base/Alert';
import SelectField from '../../base/SelectField';
import { isClassOptionSlot, isClassSpellSlot, slotAnchorId } from '../../../lib/characters/wizardChecklist';
import { pruneChoices } from '../../../lib/rules/srd521/choices';
import { averageHitDie, laterLevelDice } from '../../../lib/rules/srd521/hitPoints';
import {
  classPrefixOf,
  classSlotPrefix,
  initialClassLevel,
  subclassFeaturePrefix,
  subclassSlotId,
} from '../../../lib/rules/srd521/multiclass';
import { isLevelOrderConsistent } from '../../../lib/rules/srd521/levelOrder';
import type { CharacterBuild, ChoiceSlot, HitPointMethod, Issue, MulticlassLevel, SpellcastingInfo } from '../../../lib/rules/srd521/types';
import ChoiceSlots from './ChoiceSlots';
import { ChoiceFacts, ChoiceHead, ChoiceList, ChoiceRow, ChoiceTile, ChoiceTiles, Dots } from './choice';
import { optionPictures, thingPicture, useOptionPictures } from './optionPictures';
import { trainingLabel, type RulesLabels } from '../labels';
import { SCHOOL_ICONS } from '../schoolIcons';
import { teaser } from '../../../lib/srd/teaser';
import type { StepProps } from './types';
import type { LocalizedText } from '../../../lib/srd/content';
import { useRollStream } from '../../play/RollStream';
import { diceFormula } from '../../../lib/campaign/rollAnnounce';
import { formatMeasure } from '../../../lib/ui/units';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';

const EntryFeatures = later(() => import('./EntryFeatures'));

/** A fair roll of one die (crypto random) */
export const rollDie = (sides: number) => {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] % sides) + 1;
};

function withoutChoices(build: CharacterBuild, prefix: string): CharacterBuild['choices'] {
  return Object.fromEntries(Object.entries(build.choices).filter(([id]) => !id.startsWith(prefix)));
}

/** In the order of the names a reader sees, not of the English ones */
const byName = <T extends { name: LocalizedText }>(entries: readonly T[], labels: RulesLabels): T[] =>
  [...entries].sort((a, b) => compareLabels(labels.text(a.name), labels.text(b.name)));

interface StepClassProps extends StepProps {
  /** Highest starting level (the campaign's limit, or the rules maximum) */
  maxLevel: number;
  /** True if the limit comes from a campaign */
  campaignLimit: boolean;
  /** Offer further classes (campaign rule `multiclass`; always outside campaigns) */
  allowMulticlass?: boolean;
  /** Complete characters: the level and the class levels only change by levelling up */
  levelLocked?: boolean;
  /** Issues of the rules check, for the multiclass messages */
  issues?: readonly Issue[];
  /** Hit points of the sheet, once the ability scores are there */
  hitPoints?: number;
}

/** Drops further classes from the end until the first class keeps at least one level */
function fitMulticlass(list: readonly MulticlassLevel[], level: number): MulticlassLevel[] {
  const fitted: MulticlassLevel[] = [];
  let left = level - 1;
  for (const entry of list) {
    const levels = Math.min(entry.level, left);
    if (levels < 1) break;
    fitted.push({ ...entry, level: levels });
    left -= levels;
  }
  return fitted;
}

/** Choices without the slots of further classes that are no longer part of the build */
function withoutRemovedClasses(build: CharacterBuild, kept: readonly MulticlassLevel[]): CharacterBuild['choices'] {
  const keptPrefixes = new Set(kept.map((entry) => `${classSlotPrefix(entry.class, false)}.`));
  return Object.fromEntries(
    Object.entries(build.choices).filter(([id]) => {
      const prefix = classPrefixOf(id);
      return !prefix || prefix === 'class' || keptPrefixes.has(`${prefix}.`);
    }),
  );
}

export function StepClass(props: StepClassProps) {
  const { data, update, content, resolved, labels, t, maxLevel, campaignLimit, allowMulticlass = false, levelLocked = false, issues = [], hitPoints } = props;
  const build = data.build;
  const further = build.multiclass ?? [];
  /** Applies a new first class, level or class list; hit dice per level change, so rolls start over */
  const commit = (patch: Partial<CharacterBuild>, keepRolls = false) => {
    const next: CharacterBuild = { ...build, ...patch };
    const list = fitMulticlass(next.multiclass ?? [], next.level);
    const fitted: CharacterBuild = { ...next, multiclass: list.length > 0 ? list : undefined };
    if (!fitted.multiclass) delete fitted.multiclass;
    // The order of gained levels only holds while the class levels stay as recorded
    if (fitted.levelOrder && !isLevelOrderConsistent(fitted)) delete fitted.levelOrder;
    fitted.choices = withoutRemovedClasses(fitted, list);
    fitted.hitPoints = { method: build.hitPoints.method, rolls: keepRolls ? build.hitPoints.rolls.slice(0, fitted.level - 1) : [] };
    update({ build: pruneChoices(fitted, content) });
  };
  const select = (ref: string) => {
    if (ref === build.class) return;
    // The new first class leaves the further classes if it was one of them.
    commit({ class: ref, choices: withoutChoices(build, 'class.'), multiclass: further.filter((entry) => entry.class !== ref) });
  };
  const setLevel = (level: number) => commit({ level }, further.length === 0);
  const setFurther = (list: MulticlassLevel[]) => commit({ multiclass: list });

  const dice = laterLevelDice(resolved);
  const hitDie = resolved.classEntry?.data.hitDie;
  const mixedDice = new Set(dice).size > 1;
  const diceGroups = [...new Set(dice)].map((die) => ({ die, count: dice.filter((value) => value === die).length }));
  const averages = diceGroups.map(({ die }) => formatMessage(t.classStep.hitPointValue, { die, value: averageHitDie(die) })).join(', ');
  const setHitPoints = (method: HitPointMethod, rolls: number[]) => update({ build: { ...build, hitPoints: { method, rolls } } });
  const stream = useRollStream();
  const roll = () => {
    const rolls = dice.map(rollDie);
    setHitPoints('rolled', rolls);
    stream?.({ occasion: { kind: 'starting-hit-points', level: build.level }, formula: diceFormula(dice), dice: rolls });
  };

  const firstLevels = initialClassLevel(build);
  const showMulticlass = Boolean(build.class) && (further.length > 0 || (!levelLocked && allowMulticlass && build.level > 1));
  const takenRefs = new Set([build.class, ...further.map((entry) => entry.class)]);
  const available = byName(content.list('class'), labels).filter((entry) => !takenRefs.has(entry.ref));
  const primaryOf = (ref: string) => content.get('class', ref)?.data.primaryAbilities;
  const primaryText = (ref: string) => {
    const primary = primaryOf(ref);
    return primary ? formatMessage(t.classStep.multiclassPrerequisite, { abilities: primary.abilities.map(labels.ability).join(primary.mode === 'any' ? ' / ' : ', ') }) : '';
  };
  const emblem = (ref: string) => {
    const art = entryArt('class', ref);
    return art ? <ArtPicture id={art} icon="swords" /> : thingPicture('option', null, 'swords');
  };
  const chosen = resolved.classEntry;
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const multiclassIssues = issues.filter((issue) => issue.severity !== 'warning' && issue.path.startsWith('multiclass'));

  return (
    <div className="space-y-8">
      <WizardStepHeader title={t.classStep.title} description={t.classStep.text} />
      <ChoiceTiles label={t.classStep.title} role="radio">
        {byName(content.list('class'), labels).map((entry) => {
          const { hitDie: die, primaryAbilities: primary, savingThrows } = entry.data;
          return (
            <WizardSearchHit key={entry.ref} texts={[...Object.values(entry.name), ...primary.abilities.map(labels.ability), ...savingThrows.map(labels.ability)]}>
              <ChoiceTile
                role="radio"
                title={labels.text(entry.name)}
                text={`${formatMessage(t.classStep.die, { die })} · ${primary.abilities.map(labels.abilityShort).join(', ')}`}
                hint={entry.requiresApproval ? t.choices.needsApproval : labels.origin(entry.ref)}
                picture={emblem(entry.ref)}
                checked={build.class === entry.ref}
                onSelect={() => select(entry.ref)}
              />
            </WizardSearchHit>
          );
        })}
      </ChoiceTiles>
      {chosen && (
        <section className="space-y-3" aria-label={labels.text(chosen.name)}>
          <ChoiceHead title={labels.text(chosen.name)}>
            <Button size="sm" icon="info" onClick={() => setMore(true)}>
              {t.choices.more}
            </Button>
          </ChoiceHead>
          <ChoiceFacts
            facts={[
              [t.classStep.hitDie, formatMessage(t.classStep.die, { die: chosen.data.hitDie })],
              [t.classStep.primary, chosen.data.primaryAbilities.abilities.map(labels.ability).join(chosen.data.primaryAbilities.mode === 'any' ? ' / ' : ', ')],
              [t.classStep.saves, chosen.data.savingThrows.map(labels.ability).join(', ')],
              [t.classStep.armor, chosen.data.armor.map((value) => trainingLabel('armor', value, labels, props.dictionary)).join(', ') || t.classStep.noArmor],
            ]}
          />
          {more && <EntryFeatures entry={chosen} features={chosen.data.features} labels={labels} dictionary={props.dictionary} onClose={() => setMore(false)} />}
        </section>
      )}
      {(levelLocked || maxLevel > 1 || build.level > 1) && (
        <div className="realm-surface flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <span className="block text-sm font-semibold text-fg">{levelLocked ? t.classStep.levelCurrent : t.classStep.level}</span>
            <span className="block text-xs text-fg-secondary">
              {levelLocked ? t.classStep.levelLocked : formatMessage(campaignLimit ? t.classStep.levelHintCampaign : t.classStep.levelHint, { max: maxLevel })}
            </span>
          </div>
          {levelLocked ? (
            <span className="font-serif text-2xl font-semibold text-fg lining-nums">{build.level}</span>
          ) : (
            <NumberStepper
              value={build.level}
              min={1}
              max={Math.max(maxLevel, build.level)}
              onChange={setLevel}
              label={t.classStep.level}
              decreaseLabel={t.classStep.levelDecrease}
              increaseLabel={t.classStep.levelIncrease}
            />
          )}
        </div>
      )}
      {hitDie && build.level > 1 && (
        <section className="space-y-3" aria-label={t.classStep.hitPointsTitle}>
          <ChoiceHead title={t.classStep.hitPointsTitle} />
          <SegmentedControl<HitPointMethod>
            label={t.classStep.hitPointsTitle}
            value={build.hitPoints.method}
            onChange={(method) => (method === 'average' ? setHitPoints('average', []) : roll())}
            options={[
              { value: 'average', label: t.classStep.hitPointsAverage },
              { value: 'rolled', label: t.classStep.hitPointsRolled },
            ]}
            className="realm-choice-segments"
          />
          {build.hitPoints.method === 'rolled' && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              {build.hitPoints.rolls.length > 0 && (
                <span role="img" aria-label={formatMessage(t.classStep.hitPointRolls, { values: build.hitPoints.rolls.join(', ') })} className="flex flex-wrap gap-1.5">
                  {build.hitPoints.rolls.map((value, index) => (
                    <span key={index} className="realm-choice-die">
                      {value}
                    </span>
                  ))}
                </span>
              )}
              <Button size="sm" icon={build.hitPoints.rolls.length > 0 ? 'rotate-ccw' : 'dices'} onClick={roll}>
                {build.hitPoints.rolls.length > 0
                  ? t.classStep.rollHitPointsAgain
                  : mixedDice
                    ? formatMessage(t.classStep.rollHitPointsMulti, {
                        dice: diceGroups.map((group) => formatMessage(t.classStep.hitDiceCount, group)).join(', '),
                      })
                    : formatMessage(t.classStep.rollHitPoints, { count: dice.length, die: dice[0] ?? hitDie })}
              </Button>
            </div>
          )}
          <p className="text-sm text-fg-secondary">
            {hitPoints !== undefined && (build.hitPoints.method === 'average' || build.hitPoints.rolls.length > 0)
              ? formatMessage(t.classStep.hitPointsTotal, { points: hitPoints })
              : mixedDice
                ? formatMessage(t.classStep.hitPointsTextMulti, { values: averages })
                : formatMessage(t.classStep.hitPointsText, { value: averageHitDie(dice[0] ?? hitDie) })}
          </p>
        </section>
      )}
      {showMulticlass && build.class && (
        <section className="space-y-3" aria-label={t.classStep.multiclassTitle} id="multiclass">
          <ChoiceHead title={t.classStep.multiclassTitle}>
            {!levelLocked && allowMulticlass && available.length > 0 && firstLevels > 1 && !adding && (
              <Button size="sm" icon="plus" onClick={() => setAdding(true)}>
                {t.classStep.multiclassAdd}
              </Button>
            )}
          </ChoiceHead>
          {adding && firstLevels > 1 && (
            <>
              <p className="text-sm text-fg-secondary">{t.classStep.multiclassText}</p>
              <SelectField<string>
                label={t.classStep.multiclassAdd}
                value=""
                options={[{ value: '', label: t.classStep.multiclassChoose }, ...available.map((entry) => ({ value: entry.ref, label: labels.text(entry.name) }))]}
                onChange={(ref) => {
                  if (!ref) return;
                  setAdding(false);
                  setFurther([...further, { class: ref, level: 1 }]);
                }}
              />
            </>
          )}
          {further.length > 0 && (
            <ul className="realm-surface realm-list-rule realm-choice-list">
              <li className="realm-choice-row">
                <span className="realm-choice-row__picture">{emblem(build.class)}</span>
                <span className="min-w-0 flex-1">
                  <span className="realm-choice-row__name">{labels.entry('class', build.class)}</span>
                  <span className="realm-choice-row__text">{t.classStep.multiclassRest}</span>
                </span>
                <span className="font-serif text-xl font-semibold text-fg lining-nums">{firstLevels}</span>
              </li>
              {further.map((entry, index) => {
                const name = labels.entry('class', entry.class);
                const others = further.reduce((sum, other, at) => (at === index ? sum : sum + other.level), 0);
                return (
                  <li key={entry.class} className="realm-choice-row flex-wrap">
                    <span className="realm-choice-row__picture">{emblem(entry.class)}</span>
                    <span className="min-w-0 flex-1 basis-32">
                      <span className="realm-choice-row__name">{name}</span>
                      <span className="realm-choice-row__text">{primaryText(entry.class)}</span>
                    </span>
                    {levelLocked ? (
                      <span className="font-serif text-xl font-semibold text-fg lining-nums">{entry.level}</span>
                    ) : (
                      <NumberStepper
                        value={entry.level}
                        min={1}
                        max={Math.max(entry.level, build.level - 1 - others)}
                        onChange={(level) => setFurther(further.map((other, at) => (at === index ? { ...other, level } : other)))}
                        label={formatMessage(t.classStep.multiclassLevels, { class: name })}
                        decreaseLabel={formatMessage(t.classStep.multiclassDecrease, { class: name })}
                        increaseLabel={formatMessage(t.classStep.multiclassIncrease, { class: name })}
                        remove={{ label: formatMessage(t.classStep.multiclassRemoveLabel, { class: name }), onRemove: () => setFurther(further.filter((_, at) => at !== index)) }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!levelLocked && allowMulticlass && available.length > 0 && firstLevels <= 1 && <p className="text-sm text-fg-secondary">{t.classStep.multiclassFull}</p>}
          {multiclassIssues.map((issue, index) => (
            <Alert key={`${issue.code}|${issue.path}|${String(issue.params?.ref ?? '')}|${index}`} tone="warning">
              {labels.issue(issue)}
            </Alert>
          ))}
        </section>
      )}
    </div>
  );
}

export function StepSubclass(props: StepProps) {
  const { data, update, content, resolved, labels, t, dictionary } = props;
  const [detailRef, setDetailRef] = useState<string | null>(null);
  const pictured = useOptionPictures();
  const detailEntry = detailRef ? content.get('subclass', detailRef) : null;
  const sections = resolved.classes
    .map((cls) => ({ cls, slot: resolved.slots.find((slot) => slot.id === subclassSlotId(cls.prefix)) }))
    .filter((section): section is { cls: (typeof resolved.classes)[number]; slot: ChoiceSlot } => Boolean(section.slot));
  if (sections.length === 0) return null;
  const multi = resolved.classes.length > 1;
  const header = multi
    ? t.subclassStep.textMulti
    : formatMessage(t.subclassStep.text, { levels: sections[0].cls.entry.data.subclassFeatureLevels.join(', ') });
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.subclassStep.title} description={header} />
      {sections.map(({ cls, slot }) => {
        const picked = resolved.picks.get(slot.id)?.[0];
        const select = (ref: string) => {
          if (ref === picked) return;
          const choices = { ...withoutChoices(data.build, `${subclassFeaturePrefix(cls.prefix)}.`), [slot.id]: [ref] };
          update({ build: { ...data.build, choices } });
        };
        const brings = picked ? content.get('subclass', picked) : null;
        const picture = optionPictures(pictured, content, 'subclass', slot.options ?? []);
        const title = formatMessage(t.subclassStep.classTitle, { class: labels.text(cls.entry.name), level: cls.level });
        return (
          <section key={slot.id} className="space-y-3" aria-label={multi ? title : t.subclassStep.title} id={slotAnchorId(slot.id)}>
            {multi && <ChoiceHead title={title} hint={formatMessage(t.subclassStep.text, { levels: cls.entry.data.subclassFeatureLevels.join(', ') })} />}
            <ChoiceList label={multi ? title : t.subclassStep.title} role="radio">
              {(slot.options ?? []).map((ref) => {
                const entry = content.get('subclass', ref);
                if (!entry) return null;
                const name = labels.text(entry.name);
                return (
                  <WizardSearchHit key={ref} texts={[...Object.values(entry.name), ...entry.data.features.map((feature) => labels.text(feature.name))]}>
                    <ChoiceRow
                      role="radio"
                      title={name}
                      text={teaser(labels.text(entry.description))}
                      origin={labels.origin(ref)}
                      picture={picture?.(ref)}
                      checked={picked === ref}
                      hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
                      onSelect={() => select(ref)}
                      info={{ label: formatMessage(t.choices.detailsOf, { name }), open: () => setDetailRef(ref) }}
                    />
                  </WizardSearchHit>
                );
              })}
            </ChoiceList>
            {brings && (
              <div className="space-y-3 pt-4">
                <ChoiceHead title={formatMessage(t.subclassStep.brings, { name: labels.text(brings.name) })}>
                  <Button size="sm" icon="info" onClick={() => setDetailRef(brings.ref)}>
                    {t.choices.more}
                  </Button>
                </ChoiceHead>
                <ul className="space-y-3 text-sm">
                  {brings.data.features
                    .filter((feature) => feature.level <= cls.level)
                    .map((feature) => (
                      <li key={feature.key}>
                        <span className="font-semibold text-fg">
                          {labels.text(feature.name)}, {formatMessage(t.preview.level, { level: feature.level })}
                        </span>
                        <span className="block text-fg-secondary">{teaser(labels.text(feature.description))}</span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}
      {detailEntry && <EntryFeatures entry={detailEntry} features={detailEntry.data.features} labels={labels} dictionary={dictionary} onClose={() => setDetailRef(null)} />}
    </div>
  );
}

/** Spell slots of the character: shared slots and Pact Magic slots, a circle for each */
function SpellSlots({ spellcasting, t }: { spellcasting: readonly SpellcastingInfo[]; t: StepProps['t'] }) {
  const shared = spellcasting.find((info) => info.spellSlots.length > 0)?.spellSlots ?? [];
  const pact = spellcasting.find((info) => info.pactSlots)?.pactSlots ?? null;
  if (shared.length === 0 && !pact) return null;
  return (
    <ul aria-label={t.spellsStep.slots} className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {shared.map((count, index) => (
        <li key={index} className="flex items-center gap-2">
          <span className="sr-only">{formatMessage(t.spellsStep.slotLevel, { level: index + 1, count })}</span>
          <span aria-hidden="true">{formatMessage(t.spellsStep.slotName, { level: index + 1 })}</span>
          <Dots filled={count} count={count} />
        </li>
      ))}
      {pact && <li>{formatMessage(t.spellsStep.pactSlots, pact)}</li>}
    </ul>
  );
}

export function StepSpells(props: StepProps & { spellcasting: readonly SpellcastingInfo[] }) {
  const { resolved, content, labels, t, spellcasting } = props;
  const slots = resolved.slots.filter(isClassSpellSlot);
  const multi = spellcasting.length > 1;
  const covered = new Set(spellcasting.map((info) => info.prefix));
  // Spell choices of a class the engine has no spellcasting info for (should not happen) stay visible.
  const loose = slots.filter((slot) => !covered.has(classPrefixOf(slot.id) ?? ''));
  return (
    <div className="space-y-8">
      <WizardStepHeader title={t.spellsStep.title} description={t.spellsStep.text} />
      {multi && <SpellSlots spellcasting={spellcasting} t={t} />}
      {spellcasting.map((info) => {
        const own = slots.filter((slot) => classPrefixOf(slot.id) === info.prefix);
        const cls = resolved.classes.find((entry) => entry.prefix === info.prefix);
        const title = cls ? formatMessage(t.subclassStep.classTitle, { class: labels.text(cls.entry.name), level: cls.level }) : '';
        return (
          <section key={info.prefix} className="space-y-8" aria-label={multi ? title : undefined}>
            <div className="space-y-3">
              {multi && <ChoiceHead title={title} />}
              <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                {[
                  [t.spellsStep.attack, labels.modifier(info.attackBonus)],
                  [t.spellsStep.saveDc, String(info.saveDc)],
                ].map(([term, value]) => (
                  <div key={term} className="flex items-baseline gap-2">
                    <dt>{term}</dt>
                    <dd className="font-serif text-xl font-semibold text-fg lining-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              {!multi && <SpellSlots spellcasting={spellcasting} t={t} />}
            </div>
            {info.alwaysPrepared.length > 0 && (
              <div className="space-y-3" role="group" aria-label={t.spellsStep.alwaysPreparedTitle}>
                <ChoiceHead title={t.spellsStep.alwaysPreparedTitle} hint={t.spellsStep.alwaysPreparedText} />
                <ul className="realm-surface realm-list-rule realm-choice-list" data-columns>
                  {info.alwaysPrepared.map((ref) => {
                    const spell = content.get('spell', ref);
                    return (
                      <li key={ref} className="realm-choice-row">
                        <span className="realm-choice-row__picture">{thingPicture('spell', spell, spell ? SCHOOL_ICONS[spell.data.school] : 'sparkles')}</span>
                        <span className="realm-choice-row__word min-w-0 flex-1">{labels.entry('spell', ref)}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {own.length > 0 && <ChoiceSlots {...props} slots={own} />}
          </section>
        );
      })}
      {loose.length > 0 && <ChoiceSlots {...props} slots={loose} />}
    </div>
  );
}

export function StepClassOptions(props: StepProps) {
  const { resolved, t } = props;
  const slots = resolved.slots.filter(isClassOptionSlot);
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.classOptionsStep.title} description={t.classOptionsStep.text} />
      {slots.length === 0 ? <p className="text-sm text-fg-muted">{t.classOptionsStep.none}</p> : <ChoiceSlots {...props} slots={slots} />}
    </div>
  );
}

export function StepBackground(props: StepProps) {
  const { data, update, content, resolved, labels, t } = props;
  const select = (ref: string) => {
    if (ref === data.build.background) return;
    update({ build: { ...data.build, background: ref, backgroundBonus: {}, choices: withoutChoices(data.build, 'background.') } });
  };
  const slots = resolved.slots.filter((slot) => slot.source === 'background');
  const backgrounds = byName(content.list('background'), labels);
  const picture = optionPictures(useOptionPictures(), content, 'background', backgrounds.map(({ ref }) => ref));
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.originStep.title} description={t.originStep.text} />
      <ChoiceList label={t.originStep.title} role="radio">
        {backgrounds.map((entry) => {
          const feat = labels.backgroundFeat(entry.data);
          const skills = entry.data.skills.map(labels.skill).join(', ');
          const tools = entry.data.tools.fixed.map((tool) => labels.entry('item', content.resolve('item', tool))).join(', ');
          return (
            <WizardSearchHit key={entry.ref} texts={[...Object.values(entry.name), feat, skills, tools]}>
              <ChoiceRow
                role="radio"
                title={labels.text(entry.name)}
                origin={labels.origin(entry.ref)}
                picture={picture?.(entry.ref)}
                text={feat}
                more={[entry.data.abilityScores.map(labels.abilityShort).join(', '), skills, tools].filter(Boolean).join(' · ')}
                checked={data.build.background === entry.ref}
                hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
                onSelect={() => select(entry.ref)}
              />
            </WizardSearchHit>
          );
        })}
      </ChoiceList>
      {slots.length > 0 && <ChoiceSlots key={data.build.background} {...props} slots={slots} />}
    </div>
  );
}

export function StepSpecies(props: StepProps) {
  const { data, update, content, resolved, labels, t } = props;
  const select = (ref: string) => {
    if (ref === data.build.species) return;
    // A painted portrait of the former species goes with it; one taken from another species in the gallery stays
    const former = data.build.species ? speciesPortraits(data.build.species) : [];
    const keep = data.art && (!former.some((id) => id === data.art) || speciesPortraits(ref).some((id) => id === data.art));
    const art = keep ? data.art : undefined;
    update({ build: { ...data.build, species: ref, choices: withoutChoices(data.build, 'species.') }, art });
  };
  const slots = resolved.slots.filter((slot) => slot.source === 'species');
  const { dictionary } = props;
  const chosen = data.build.species ? content.get('species', data.build.species) : null;
  const [more, setMore] = useState(false);
  return (
    <div className="space-y-8">
      <WizardStepHeader title={t.speciesStep.title} description={t.speciesStep.text} />
      <ChoiceTiles label={t.speciesStep.title} role="radio">
        {byName(content.list('species'), labels).map((entry) => {
          const art = entryArt('species', entry.ref);
          return (
            <WizardSearchHit key={entry.ref} texts={Object.values(entry.name)}>
              <ChoiceTile
                role="radio"
                title={labels.text(entry.name)}
                text={entry.data.edition === '5.1' ? dictionary.srdEntry.edition51 : labels.origin(entry.ref)}
                hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
                picture={art ? <ArtPicture id={art} /> : thingPicture('option', null, 'user')}
                checked={data.build.species === entry.ref}
                onSelect={() => select(entry.ref)}
              />
            </WizardSearchHit>
          );
        })}
      </ChoiceTiles>
      {chosen && (
        <section className="space-y-3" aria-label={labels.text(chosen.name)}>
          <ChoiceHead title={labels.text(chosen.name)}>
            <Button size="sm" icon="info" onClick={() => setMore(true)}>
              {t.choices.more}
            </Button>
          </ChoiceHead>
          <ChoiceFacts
            facts={[
              [t.speciesStep.size, chosen.data.sizes.map((size) => dictionary.rules.sizes[size]).join(' / ')],
              [t.speciesStep.speed, formatMeasure(chosen.data.speed, 'foot')],
              chosen.data.darkvision ? [t.speciesStep.darkvision, formatMeasure(chosen.data.darkvision, 'foot')] : null,
            ]}
          />
          {more && <EntryFeatures entry={chosen} features={chosen.data.traits} levels={false} labels={labels} dictionary={dictionary} onClose={() => setMore(false)} />}
        </section>
      )}
      {slots.length > 0 && <ChoiceSlots key={data.build.species} {...props} slots={slots} />}
    </div>
  );
}

export function StepLanguages(props: StepProps) {
  const { resolved, t } = props;
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.languagesStep.title} description={t.languagesStep.text} />
      <ChoiceSlots {...props} slots={resolved.slots.filter((slot) => slot.source === 'languages')} />
    </div>
  );
}
