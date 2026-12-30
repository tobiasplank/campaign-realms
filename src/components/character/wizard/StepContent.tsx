/**
 * Content-choice steps of the character wizard: class (with starting level,
 * further classes and hit points), subclass, class options, spells, background, species and
 * languages. Choosing a new class, background or species drops the picks
 * that belonged to the previous one; changing the level drops picks of
 * slots the new level doesn't have.
 */
import { EntryNotice } from '../../content/SrdNotice';
import { useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import Button from '../../base/Button';
import NumberStepper from '../../base/NumberStepper';
import OptionCard from '../../base/OptionCard';
import ArtPicture from '../../base/ArtPicture';
import { entryArt, portraitArt, speciesPortraits } from '../../../lib/art';
import { WizardSearchHit } from '../../base/wizard/WizardSearch';
import RulesText from '../../base/RulesText';
import SegmentedControl from '../../base/SegmentedControl';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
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
import { optionPictures, useOptionPictures } from './optionPictures';
import PortraitImage from '../PortraitImage';
import { PortraitFileInput, PortraitTools } from './StepDetails';
import { usePortraitUpload } from './usePortraitUpload';
import PortraitGallery from './PortraitGallery';
import type { StepProps } from './types';
import { useRollStream } from '../../play/RollStream';
import { diceFormula } from '../../../lib/campaign/rollAnnounce';
import { formatMeasure } from '../../../lib/ui/units';
import '../../../styles/sheet.css';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';


/** A fair roll of one die (crypto random) */
export const rollDie = (sides: number) => {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] % sides) + 1;
};

function withoutChoices(build: CharacterBuild, prefix: string): CharacterBuild['choices'] {
  return Object.fromEntries(Object.entries(build.choices).filter(([id]) => !id.startsWith(prefix)));
}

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
  const { data, update, content, resolved, labels, t, maxLevel, campaignLimit, allowMulticlass = false, levelLocked = false, issues = [] } = props;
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
  const available = content.list('class').filter((entry) => !takenRefs.has(entry.ref));
  const primaryText = (ref: string) => {
    const entry = content.get('class', ref);
    if (!entry) return '';
    const { mode, abilities } = entry.data.primaryAbilities;
    return formatMessage(t.classStep.multiclassPrerequisite, { abilities: abilities.map(labels.ability).join(mode === 'any' ? ' / ' : ', ') });
  };
  const multiclassIssues = issues.filter((issue) => issue.severity !== 'warning' && issue.path.startsWith('multiclass'));

  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.classStep.title} description={t.classStep.text} />
      {levelLocked ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-4 py-3">
          <div>
            <span className="block text-sm font-semibold text-fg">{t.classStep.levelCurrent}</span>
            <span className="block text-2xs text-fg-muted">{t.classStep.levelLocked}</span>
          </div>
          <span className="text-sm font-semibold text-fg">{build.level}</span>
        </div>
      ) : (maxLevel > 1 || build.level > 1) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-4 py-3">
          <div>
            <span className="block text-sm font-semibold text-fg">{t.classStep.level}</span>
            <span className="block text-2xs text-fg-muted">
              {formatMessage(campaignLimit ? t.classStep.levelHintCampaign : t.classStep.levelHint, { max: maxLevel })}
            </span>
          </div>
          <NumberStepper
            value={build.level}
            min={1}
            max={Math.max(maxLevel, build.level)}
            onChange={setLevel}
            label={t.classStep.level}
            decreaseLabel={t.classStep.levelDecrease}
            increaseLabel={t.classStep.levelIncrease}
          />
        </div>
      )}
      <div role="radiogroup" aria-label={t.classStep.title} className="realm-option-grid">
        {content.list('class').map((entry) => {
          const data = entry.data;
          const primary = data.primaryAbilities.abilities.map(labels.ability).join(data.primaryAbilities.mode === 'any' ? ' / ' : ', ');
          const saves = data.savingThrows.map(labels.ability).join(', ');
          const art = entryArt('class', entry.ref);
          return (
            <WizardSearchHit key={entry.ref} texts={[...Object.values(entry.name), primary, saves]}>
              <OptionCard
                title={labels.text(entry.name)}
                origin={labels.origin(entry.ref)}
                checked={props.data.build.class === entry.ref}
                onSelect={() => select(entry.ref)}
                hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
                badge={formatMessage(t.classStep.hitDie, { die: data.hitDie })}
                description={formatMessage(t.classStep.primary, { abilities: primary })}
                media={art ? <ArtPicture id={art} icon="swords" /> : undefined}
              >
                <span className="block text-2xs text-fg-faint">{formatMessage(t.classStep.saves, { abilities: saves })}</span>
              </OptionCard>
            </WizardSearchHit>
          );
        })}
      </div>
      {showMulticlass && build.class && (
        <section className="space-y-3 pt-2 border-t border-line-subtle" aria-label={t.classStep.multiclassTitle} id="multiclass">
          <h3 className="font-serif font-bold text-heading">{t.classStep.multiclassTitle}</h3>
          <p className="text-xs text-fg-muted">{t.classStep.multiclassText}</p>
          <ul className="space-y-2">
            <li className="rounded-lg border border-line-subtle bg-surface px-4 py-3">
              <span className="block text-sm font-semibold text-fg">
                {formatMessage(t.classStep.multiclassFirst, { class: labels.entry('class', build.class), levels: firstLevels })}
              </span>
              {further.length > 0 && <span className="block text-2xs text-fg-muted">{primaryText(build.class)}</span>}
            </li>
            {further.map((entry, index) => {
              const name = labels.entry('class', entry.class);
              const othersLevels = further.reduce((sum, other, otherIndex) => (otherIndex === index ? sum : sum + other.level), 0);
              return (
                <li key={entry.class} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-4 py-3">
                  <div>
                    <span className="block text-sm font-semibold text-fg">{name}</span>
                    <span className="block text-2xs text-fg-muted">{primaryText(entry.class)}</span>
                  </div>
                  {levelLocked ? (
                    <span className="text-sm text-fg-secondary">{formatMessage(t.classStep.multiclassLevelCount, { levels: entry.level })}</span>
                  ) : (
                  <div className="flex items-center gap-3">
                    <NumberStepper
                      value={entry.level}
                      min={1}
                      max={Math.max(entry.level, build.level - 1 - othersLevels)}
                      onChange={(level) => setFurther(further.map((other, otherIndex) => (otherIndex === index ? { ...other, level } : other)))}
                      label={formatMessage(t.classStep.multiclassLevels, { class: name })}
                      decreaseLabel={formatMessage(t.classStep.multiclassDecrease, { class: name })}
                      increaseLabel={formatMessage(t.classStep.multiclassIncrease, { class: name })}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="trash"
                      aria-label={formatMessage(t.classStep.multiclassRemoveLabel, { class: name })}
                      onClick={() => setFurther(further.filter((_, otherIndex) => otherIndex !== index))}
                    >
                      {t.classStep.multiclassRemove}
                    </Button>
                  </div>
                  )}
                </li>
              );
            })}
          </ul>
          {!levelLocked && allowMulticlass && available.length > 0 && (firstLevels > 1 ? (
            <SelectField<string>
              label={t.classStep.multiclassAdd}
              value=""
              options={[{ value: '', label: t.classStep.multiclassChoose }, ...available.map((entry) => ({ value: entry.ref, label: labels.text(entry.name) }))]}
              onChange={(ref) => ref && setFurther([...further, { class: ref, level: 1 }])}
            />
          ) : (
            <p className="text-xs text-fg-muted">{t.classStep.multiclassFull}</p>
          ))}
          {multiclassIssues.map((issue, index) => (
            <Alert key={`${issue.code}|${issue.path}|${String(issue.params?.ref ?? '')}|${index}`} tone="warning">
              {labels.issue(issue)}
            </Alert>
          ))}
        </section>
      )}
      {hitDie && build.level > 1 && (
        <section className="space-y-3 pt-2 border-t border-line-subtle" aria-label={t.classStep.hitPointsTitle}>
          <h3 className="font-serif font-bold text-heading">{t.classStep.hitPointsTitle}</h3>
          <>
              <p className="text-xs text-fg-muted">
                {mixedDice
                  ? formatMessage(t.classStep.hitPointsTextMulti, { values: averages })
                  : formatMessage(t.classStep.hitPointsText, { value: averageHitDie(dice[0] ?? hitDie) })}
              </p>
              <SegmentedControl<HitPointMethod>
                label={t.classStep.hitPointsTitle}
                value={build.hitPoints.method}
                onChange={(method) => (method === 'average' ? setHitPoints('average', []) : roll())}
                options={[
                  { value: 'average', label: t.classStep.hitPointsAverage },
                  { value: 'rolled', label: t.classStep.hitPointsRolled },
                ]}
              />
              {build.hitPoints.method === 'rolled' && (
                <div className="flex flex-wrap items-center gap-3">
                  <Button size="sm" icon="dices" onClick={roll}>
                    {build.hitPoints.rolls.length > 0
                      ? t.classStep.rollHitPointsAgain
                      : mixedDice
                        ? formatMessage(t.classStep.rollHitPointsMulti, {
                            dice: diceGroups.map((group) => formatMessage(t.classStep.hitDiceCount, group)).join(', '),
                          })
                        : formatMessage(t.classStep.rollHitPoints, { count: dice.length, die: dice[0] ?? hitDie })}
                  </Button>
                  {build.hitPoints.rolls.length > 0 && (
                    <span className="text-xs text-fg-secondary">{formatMessage(t.classStep.hitPointRolls, { values: build.hitPoints.rolls.join(', ') })}</span>
                  )}
                </div>
              )}
          </>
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
        const picture = optionPictures(pictured, content, 'subclass', slot.options ?? []);
        const title = formatMessage(t.subclassStep.classTitle, { class: labels.text(cls.entry.name), level: cls.level });
        return (
          <section key={slot.id} className="space-y-3" aria-label={multi ? title : t.subclassStep.title} id={slotAnchorId(slot.id)}>
            {multi && (
              <>
                <h3 className="font-serif font-bold text-heading">{title}</h3>
                <p className="text-xs text-fg-muted">{formatMessage(t.subclassStep.text, { levels: cls.entry.data.subclassFeatureLevels.join(', ') })}</p>
              </>
            )}
            <div role="radiogroup" aria-label={multi ? title : t.subclassStep.title} className={(slot.options?.length ?? 0) > 1 ? 'realm-option-grid' : 'grid gap-4'}>
              {(slot.options ?? []).map((ref) => {
                const entry = content.get('subclass', ref);
                if (!entry) return null;
                const features = entry.data.features.filter((feature) => feature.level <= cls.level).map((feature) => labels.text(feature.name));
                return (
                  <WizardSearchHit key={ref} texts={[...Object.values(entry.name), ...features]}>
                    <div className="space-y-1.5">
                      <OptionCard
                        title={labels.text(entry.name)}
                        origin={labels.origin(ref)}
                        media={picture?.(ref)}
                        checked={picked === ref}
                        onSelect={() => select(ref)}
                        hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
                        description={features.join(' · ')}
                      />
                      <button type="button" className="realm-details-link" onClick={() => setDetailRef(ref)}>
                        <Icon name="info" />
                        {dictionary.ui.details}
                      </button>
                    </div>
                  </WizardSearchHit>
                );
              })}
            </div>
          </section>
        );
      })}
      {detailEntry && (
        <DetailDrawer open title={labels.text(detailEntry.name)} onClose={() => setDetailRef(null)} closeLabel={dictionary.ui.close}>
          <div className="space-y-4">
            <RulesText text={labels.text(detailEntry.description)} />
            <h3 className="text-2xs font-semibold uppercase tracking-wide text-fg-muted">{t.subclassStep.features}</h3>
            {detailEntry.data.features.map((feature) => (
              <div key={feature.key} className="space-y-1">
                <p className="text-xs font-semibold text-fg">
                  {labels.text(feature.name)} <span className="font-normal text-fg-faint">({formatMessage(t.preview.level, { level: feature.level })})</span>
                </p>
                <RulesText text={labels.text(feature.description)} />
              </div>
            ))}
            <EntryNotice dictionary={dictionary} entry={detailEntry} />
          </div>
        </DetailDrawer>
      )}
    </div>
  );
}

/** Spell slots of the character: shared slots and Pact Magic slots */
function slotSummary(spellcasting: readonly SpellcastingInfo[], t: StepProps['t']): string {
  const shared = spellcasting.find((info) => info.spellSlots.length > 0)?.spellSlots ?? [];
  const pact = spellcasting.find((info) => info.pactSlots)?.pactSlots ?? null;
  return [
    ...shared.map((count, index) => formatMessage(t.spellsStep.slotLevel, { level: index + 1, count })),
    ...(pact ? [formatMessage(t.spellsStep.pactSlots, pact)] : []),
  ].join(' · ');
}

export function StepSpells(props: StepProps & { spellcasting: readonly SpellcastingInfo[] }) {
  const { resolved, labels, t, spellcasting } = props;
  const slots = resolved.slots.filter(isClassSpellSlot);
  const multi = spellcasting.length > 1;
  const summary = slotSummary(spellcasting, t);
  const covered = new Set(spellcasting.map((info) => info.prefix));
  // Spell choices of a class the engine has no spellcasting info for (should not happen) stay visible.
  const loose = slots.filter((slot) => !covered.has(classPrefixOf(slot.id) ?? ''));
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.spellsStep.title} description={t.spellsStep.text} />
      {multi && summary && (
        <p className="rounded-lg border border-line-subtle bg-surface px-3 py-2 text-xs">
          <span className="block text-2xs text-fg-muted">{t.spellsStep.slots}</span>
          <span className="font-semibold text-fg">{summary}</span>
        </p>
      )}
      {spellcasting.map((info) => {
        const own = slots.filter((slot) => classPrefixOf(slot.id) === info.prefix);
        const cls = resolved.classes.find((entry) => entry.prefix === info.prefix);
        const title = cls ? formatMessage(t.subclassStep.classTitle, { class: labels.text(cls.entry.name), level: cls.level }) : '';
        return (
          <section key={info.prefix} className={multi ? 'space-y-4 pt-2 border-t border-line-subtle' : 'space-y-6'} aria-label={multi ? title : undefined}>
            {multi && <h3 className="font-serif font-bold text-heading">{title}</h3>}
            <dl className="grid gap-2 sm:grid-cols-3 text-xs">
              {[
                [t.spellsStep.saveDc, String(info.saveDc)],
                [t.spellsStep.attack, labels.modifier(info.attackBonus)],
                ...(multi ? [] : [[t.spellsStep.slots, summary]]),
              ].map(([term, value]) => (
                <div key={term} className="rounded-lg border border-line-subtle bg-surface px-3 py-2">
                  <dt className="text-2xs text-fg-muted">{term}</dt>
                  <dd className="font-semibold text-fg">{value}</dd>
                </div>
              ))}
            </dl>
            {info.alwaysPrepared.length > 0 && (
              <div className="space-y-2" role="group" aria-label={t.spellsStep.alwaysPreparedTitle}>
                <h4 className="text-sm font-semibold text-fg">{t.spellsStep.alwaysPreparedTitle}</h4>
                <p className="text-xs text-fg-muted">{t.spellsStep.alwaysPreparedText}</p>
                <ul className="flex flex-wrap gap-2 text-xs">
                  {info.alwaysPrepared.map((ref) => (
                    <li key={ref} className="px-2 py-1 rounded-md border border-line-gold text-gold">
                      {labels.entry('spell', ref)}
                    </li>
                  ))}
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
  const backgrounds = content.list('background');
  const picture = optionPictures(useOptionPictures(), content, 'background', backgrounds.map(({ ref }) => ref));
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.originStep.title} description={t.originStep.text} />
      <div role="radiogroup" aria-label={t.originStep.title} className="realm-option-grid">
        {backgrounds.map((entry) => {
          const feat = labels.backgroundFeat(entry.data);
          const skills = entry.data.skills.map(labels.skill).join(', ');
          const tools = entry.data.tools.fixed.map((tool) => labels.entry('item', content.resolve('item', tool))).join(', ');
          return (
            <WizardSearchHit key={entry.ref} texts={[...Object.values(entry.name), feat, skills, tools]}>
              <OptionCard
                title={labels.text(entry.name)}
                origin={labels.origin(entry.ref)}
                media={picture?.(entry.ref)}
                checked={data.build.background === entry.ref}
                onSelect={() => select(entry.ref)}
                hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
                description={feat}
              >
                <span className="block text-2xs text-fg-faint">
                  {formatMessage(t.originStep.abilities, { abilities: entry.data.abilityScores.map(labels.abilityShort).join(', ') })}
                </span>
                <span className="block text-2xs text-fg-faint">
                  {formatMessage(t.originStep.skills, { skills })}
                </span>
                {entry.data.tools.fixed.length > 0 && (
                  <span className="block text-2xs text-fg-faint">
                    {formatMessage(t.originStep.tools, { tools })}
                  </span>
                )}
              </OptionCard>
            </WizardSearchHit>
          );
        })}
      </div>
      {slots.length > 0 && (
        <div className="space-y-4 pt-2 border-t border-line-subtle">
          <h3 className="font-serif font-bold text-heading">{t.originStep.choicesTitle}</h3>
          <ChoiceSlots {...props} slots={slots} />
        </div>
      )}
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
  const portraits = data.build.species ? speciesPortraits(data.build.species) : [];
  const upload = usePortraitUpload(data, update, t.detailsStep, props.pictures);
  const [gallery, setGallery] = useState(false);
  const choosePainted = (id: string) => (data.portrait ? upload.remove(id) : update({ art: id }));
  // A painted portrait of another species, chosen in the gallery, shows as its own choice
  const foreign = !data.portrait && data.art && !portraits.some((id) => id === data.art) ? portraitArt(data.art) : null;
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.speciesStep.title} description={t.speciesStep.text} />
      <div role="radiogroup" aria-label={t.speciesStep.title} className="realm-option-grid">
        {content.list('species').map((entry) => {
          const art = entryArt('species', entry.ref);
          return (
          <WizardSearchHit key={entry.ref} texts={Object.values(entry.name)}>
            <OptionCard
              media={art ? <ArtPicture id={art} /> : undefined}
              title={labels.text(entry.name)}
              origin={labels.origin(entry.ref)}
              checked={data.build.species === entry.ref}
              onSelect={() => select(entry.ref)}
              hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
              badge={entry.data.edition === '5.1' ? props.dictionary.srdEntry.edition51 : undefined}
              description={[
                entry.data.sizes.map((size) => props.dictionary.rules.sizes[size]).join(' / '),
                formatMessage(t.speciesStep.speed, { speed: formatMeasure(entry.data.speed, 'foot') }),
                entry.data.darkvision ? formatMessage(t.speciesStep.darkvision, { range: formatMeasure(entry.data.darkvision, 'foot') }) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            />
          </WizardSearchHit>
          );
        })}
      </div>
      {data.build.species && !props.playerOnly && (
        <div className="space-y-3 pt-2 border-t border-line-subtle">
          <h3 className="font-serif font-bold text-heading">{t.speciesStep.portraitTitle}</h3>
          <p className="text-xs text-fg-muted">{t.speciesStep.portraitText}</p>
          <div role="radiogroup" aria-label={t.speciesStep.portraitTitle} className="realm-portrait-choices">
            {portraits.map((id, index) => {
              const checked = !data.portrait && data.art === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  aria-label={formatMessage(t.speciesStep.portraitOption, { number: index + 1 })}
                  className="realm-portrait-choice"
                  onClick={() => choosePainted(id)}
                >
                  <ArtPicture id={id} />
                  {checked && <Icon name="check" className="realm-portrait-choice__mark" />}
                </button>
              );
            })}
            {foreign && (
              <button type="button" role="radio" aria-checked aria-label={t.speciesStep.portraitChosen} className="realm-portrait-choice">
                <ArtPicture id={foreign} />
                <Icon name="check" className="realm-portrait-choice__mark" />
              </button>
            )}
            <button
              type="button"
              role="radio"
              aria-checked={data.portrait !== null}
              aria-label={data.portrait ? t.detailsStep.portraitChoose : undefined}
              className="realm-portrait-choice realm-portrait-choice--icon"
              onClick={upload.open}
              disabled={upload.uploading}
            >
              {data.portrait ? (
                <PortraitImage portrait={data.portrait} alt={formatMessage(props.dictionary.characters.card.portraitAlt, { name: data.name })} className="w-full h-full border-0 rounded-none" />
              ) : (
                <>
                  <Icon name={upload.uploading ? 'loader' : 'upload'} size={28} className={upload.uploading ? 'animate-spin' : undefined} />
                  <span className="text-2xs">{upload.uploading ? t.detailsStep.portraitUploading : t.speciesStep.portraitUpload}</span>
                </>
              )}
              {data.portrait && <Icon name="check" className="realm-portrait-choice__mark" />}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!data.portrait && !data.art}
              className="realm-portrait-choice realm-portrait-choice--icon"
              onClick={() => (data.portrait ? upload.remove() : update({ art: undefined }))}
            >
              <Icon name="emblem-character" size={32} />
              <span className="text-2xs">{t.speciesStep.portraitNone}</span>
            </button>
          </div>
          <Button variant="secondary" size="sm" icon="image" onClick={() => setGallery(true)}>
            {t.speciesStep.portraitAll}
          </Button>
          <PortraitGallery
            open={gallery}
            onClose={() => setGallery(false)}
            selected={data.portrait ? null : (data.art ?? null)}
            onSelect={choosePainted}
            content={content}
            labels={labels}
            t={t.speciesStep}
            closeLabel={props.dictionary.ui.close}
          />
          <PortraitFileInput upload={upload} />
          <PortraitTools data={data} update={update} upload={upload} dictionary={props.dictionary} t={t.detailsStep} />
        </div>
      )}
      {slots.length > 0 && (
        <div className="space-y-4 pt-2 border-t border-line-subtle">
          <h3 className="font-serif font-bold text-heading">{t.speciesStep.choicesTitle}</h3>
          <ChoiceSlots {...props} slots={slots} />
        </div>
      )}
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
