/**
 * Content-choice steps of the character wizard: class (with starting level
 * and hit points), subclass, class options, spells, background, species and
 * languages. Choosing a new class, background or species drops the picks
 * that belonged to the previous one; changing the level drops picks of
 * slots the new level doesn't have.
 */
import { useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import Button from '../../base/Button';
import NumberStepper from '../../base/NumberStepper';
import OptionCard from '../../base/OptionCard';
import RulesText from '../../base/RulesText';
import SegmentedControl from '../../base/SegmentedControl';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { formatMessage } from '../../../lib/ui/format';
import { alwaysPreparedSpells, pruneChoices } from '../../../lib/rules/srd521/choices';
import { averageHitDie } from '../../../lib/rules/srd521/hitPoints';
import type { CharacterBuild, ChoiceSlot, HitPointMethod, SpellcastingInfo } from '../../../lib/rules/srd521/types';
import ChoiceSlots from './ChoiceSlots';
import type { StepProps } from './types';

/** Slots with their own wizard steps; the class options step shows the rest */
export const isSubclassSlot = (slot: ChoiceSlot) => slot.id === 'class.subclass';
export const isClassSpellSlot = (slot: ChoiceSlot) => slot.id === 'class.cantrips' || slot.id === 'class.spells';
export const isClassOptionSlot = (slot: ChoiceSlot) => slot.source === 'class' && !isSubclassSlot(slot) && !isClassSpellSlot(slot);

const rollDie = (sides: number) => {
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
  /** Local hit point rolls; a campaign only accepts rolls from its dice stream */
  allowRolledHitPoints: boolean;
}

export function StepClass(props: StepClassProps) {
  const { data, update, content, resolved, labels, t, maxLevel, campaignLimit, allowRolledHitPoints } = props;
  const build = data.build;
  const select = (ref: string) => {
    if (ref === build.class) return;
    // A new hit die invalidates earlier rolls.
    update({ build: { ...build, class: ref, choices: withoutChoices(build, 'class.'), hitPoints: { method: build.hitPoints.method, rolls: [] } } });
  };
  const setLevel = (level: number) => {
    const next: CharacterBuild = { ...build, level, hitPoints: { ...build.hitPoints, rolls: build.hitPoints.rolls.slice(0, level - 1) } };
    update({ build: pruneChoices(next, content) });
  };
  const hitDie = resolved.classEntry?.data.hitDie;
  const setHitPoints = (method: HitPointMethod, rolls: number[]) => update({ build: { ...build, hitPoints: { method, rolls } } });
  const roll = () => hitDie && setHitPoints('rolled', Array.from({ length: build.level - 1 }, () => rollDie(hitDie)));

  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.classStep.title} description={t.classStep.text} />
      {(maxLevel > 1 || build.level > 1) && (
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
      <div role="radiogroup" aria-label={t.classStep.title} className="grid gap-3 sm:grid-cols-2">
        {content.list('class').map((entry) => {
          const data = entry.data;
          const primary = data.primaryAbilities.abilities.map(labels.ability).join(data.primaryAbilities.mode === 'any' ? ' / ' : ', ');
          return (
            <OptionCard
              key={entry.ref}
              title={labels.text(entry.name)}
              checked={props.data.build.class === entry.ref}
              onSelect={() => select(entry.ref)}
              hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
              badge={formatMessage(t.classStep.hitDie, { die: data.hitDie })}
              description={formatMessage(t.classStep.primary, { abilities: primary })}
            >
              <span className="block text-2xs text-fg-faint">
                {formatMessage(t.classStep.saves, { abilities: data.savingThrows.map(labels.ability).join(', ') })}
              </span>
            </OptionCard>
          );
        })}
      </div>
      {hitDie && build.level > 1 && (
        <section className="space-y-3 pt-2 border-t border-line-subtle" aria-label={t.classStep.hitPointsTitle}>
          <h3 className="font-serif font-bold text-heading">{t.classStep.hitPointsTitle}</h3>
          {allowRolledHitPoints ? (
            <>
              <p className="text-xs text-fg-muted">{formatMessage(t.classStep.hitPointsText, { value: averageHitDie(hitDie) })}</p>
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
                      : formatMessage(t.classStep.rollHitPoints, { count: build.level - 1, die: hitDie })}
                  </Button>
                  {build.hitPoints.rolls.length > 0 && (
                    <span className="text-xs text-fg-secondary">{formatMessage(t.classStep.hitPointRolls, { values: build.hitPoints.rolls.join(', ') })}</span>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-fg-muted">{formatMessage(t.classStep.hitPointsCampaign, { value: averageHitDie(hitDie) })}</p>
          )}
        </section>
      )}
    </div>
  );
}

export function StepSubclass(props: StepProps) {
  const { data, update, content, resolved, labels, t, dictionary } = props;
  const [detailRef, setDetailRef] = useState<string | null>(null);
  const detailEntry = detailRef ? content.get('subclass', detailRef) : null;
  const classEntry = resolved.classEntry;
  const slot = resolved.slots.find(isSubclassSlot);
  if (!classEntry || !slot) return null;
  const picked = resolved.picks.get(slot.id)?.[0];
  const select = (ref: string) => {
    if (ref === picked) return;
    const choices = { ...withoutChoices(data.build, 'subclass.'), [slot.id]: [ref] };
    update({ build: { ...data.build, choices } });
  };
  const levels = classEntry.data.subclassFeatureLevels.join(', ');
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.subclassStep.title} description={formatMessage(t.subclassStep.text, { levels })} />
      <div role="radiogroup" aria-label={t.subclassStep.title} className={(slot.options?.length ?? 0) > 1 ? 'grid gap-4 lg:grid-cols-2' : 'grid gap-4'}>
        {(slot.options ?? []).map((ref) => {
          const entry = content.get('subclass', ref);
          if (!entry) return null;
          return (
            <div key={ref} className="space-y-1.5">
              <OptionCard
                title={labels.text(entry.name)}
                checked={picked === ref}
                onSelect={() => select(ref)}
                hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
                description={entry.data.features
                  .filter((feature) => feature.level <= data.build.level)
                  .map((feature) => labels.text(feature.name))
                  .join(' · ')}
              />
              <button type="button" className="realm-details-link" onClick={() => setDetailRef(ref)}>
                <Icon name="info" />
                {dictionary.ui.details}
              </button>
            </div>
          );
        })}
      </div>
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
          </div>
        </DetailDrawer>
      )}
    </div>
  );
}

export function StepSpells(props: StepProps & { spellcasting: SpellcastingInfo | null }) {
  const { resolved, content, labels, t, spellcasting } = props;
  const slots = resolved.slots.filter(isClassSpellSlot);
  const always = alwaysPreparedSpells(resolved, content);
  const slotSummary = spellcasting
    ? spellcasting.pactSlots
      ? formatMessage(t.spellsStep.pactSlots, spellcasting.pactSlots)
      : spellcasting.spellSlots.map((count, index) => formatMessage(t.spellsStep.slotLevel, { level: index + 1, count })).join(' · ')
    : '';
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.spellsStep.title} description={t.spellsStep.text} />
      {spellcasting && (
        <dl className="grid gap-2 sm:grid-cols-3 text-xs">
          {[
            [t.spellsStep.saveDc, String(spellcasting.saveDc)],
            [t.spellsStep.attack, labels.modifier(spellcasting.attackBonus)],
            [t.spellsStep.slots, slotSummary],
          ].map(([term, value]) => (
            <div key={term} className="rounded-lg border border-line-subtle bg-surface px-3 py-2">
              <dt className="text-2xs text-fg-muted">{term}</dt>
              <dd className="font-semibold text-fg">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {always.length > 0 && (
        <section className="space-y-2" aria-label={t.spellsStep.alwaysPreparedTitle}>
          <h3 className="text-sm font-semibold text-fg">{t.spellsStep.alwaysPreparedTitle}</h3>
          <p className="text-xs text-fg-muted">{t.spellsStep.alwaysPreparedText}</p>
          <ul className="flex flex-wrap gap-2 text-xs">
            {always.map((ref) => (
              <li key={ref} className="px-2 py-1 rounded-md border border-line-gold text-gold">
                {labels.entry('spell', ref)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <ChoiceSlots {...props} slots={slots} />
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
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.originStep.title} description={t.originStep.text} />
      <div role="radiogroup" aria-label={t.originStep.title} className="grid gap-3 sm:grid-cols-2">
        {content.list('background').map((entry) => (
          <OptionCard
            key={entry.ref}
            title={labels.text(entry.name)}
            checked={data.build.background === entry.ref}
            onSelect={() => select(entry.ref)}
            hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
            description={formatMessage(t.originStep.feat, { feat: labels.entry('feat', content.resolve('feat', entry.data.feat.feat)) })}
          >
            <span className="block text-2xs text-fg-faint">
              {formatMessage(t.originStep.abilities, { abilities: entry.data.abilityScores.map(labels.abilityShort).join(', ') })}
            </span>
            <span className="block text-2xs text-fg-faint">
              {formatMessage(t.originStep.skills, { skills: entry.data.skills.map(labels.skill).join(', ') })}
            </span>
          </OptionCard>
        ))}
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
    update({ build: { ...data.build, species: ref, choices: withoutChoices(data.build, 'species.') } });
  };
  const slots = resolved.slots.filter((slot) => slot.source === 'species');
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.speciesStep.title} description={t.speciesStep.text} />
      <div role="radiogroup" aria-label={t.speciesStep.title} className="grid gap-3 sm:grid-cols-2">
        {content.list('species').map((entry) => (
          <OptionCard
            key={entry.ref}
            title={labels.text(entry.name)}
            checked={data.build.species === entry.ref}
            onSelect={() => select(entry.ref)}
            hint={entry.requiresApproval ? t.choices.needsApproval : undefined}
            description={[
              entry.data.sizes.map((size) => props.dictionary.rules.sizes[size]).join(' / '),
              formatMessage(t.speciesStep.speed, { speed: entry.data.speed }),
              entry.data.darkvision ? formatMessage(t.speciesStep.darkvision, { range: entry.data.darkvision }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        ))}
      </div>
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
