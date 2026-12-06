/**
 * The build steps of the character wizard (class with subclass, options and
 * spells; origin with species and languages; abilities; alignment) and the
 * list of open points, shared by the character wizard and NPCs with class
 * levels (plan section 7.2).
 *
 * The steps read the draft from the hook's arguments, not from the step
 * context, so a wizard over another data type can embed them (`embedSteps`).
 */
import { useMemo } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import type { WizardStep, WizardStepContext } from '../../base/wizard/types';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { focusTarget, slotAnchorId } from '../../../lib/ui/focusTarget';
import { resolveBuild, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { deriveFromResolved } from '../../../lib/rules/srd521/derive';
import { MAX_LEVEL, validateResolved, type RulesOptions } from '../../../lib/rules/srd521/validate';
import type { CharacterSheet, ChoiceSlot, Issue } from '../../../lib/rules/srd521/types';
import type { RulesLabels } from '../labels';
import {
  isClassOptionSlot,
  isClassSpellSlot,
  isSubclassSlot,
  StepBackground,
  StepClass,
  StepClassOptions,
  StepLanguages,
  StepSpecies,
  StepSpells,
  StepSubclass,
} from './StepContent';
import StepAbilities from './StepAbilities';
import { StepAlignment } from './StepDetails';
import { isSlotOpen } from './ChoiceSlots';
import type { CharacterDraft, StepProps } from './types';

export interface BuildStepsOptions {
  data: CharacterDraft;
  update: (patch: Partial<CharacterDraft>) => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  rulesOptions: RulesOptions;
  allowRolledHitPoints: boolean;
  /** Hides the level and the class levels: complete characters gain levels by levelling up */
  levelLocked?: boolean;
  /** Prefix of the step keys, when the steps join another wizard */
  keyPrefix?: string;
}

export interface BuildSteps {
  resolved: ResolvedBuild;
  sheet: CharacterSheet;
  issues: Issue[];
  classStep: WizardStep<CharacterDraft>;
  originStep: WizardStep<CharacterDraft>;
  abilitiesStep: WizardStep<CharacterDraft>;
  alignmentStep: WizardStep<CharacterDraft>;
  /** Step (with prefix) and element where an issue is fixed (feedback 3.4) */
  issueTarget: (issue: Issue) => { step: string; selector: string | null };
}

export function useBuildSteps({ data, update, content, labels, dictionary, rulesOptions, allowRolledHitPoints, levelLocked = false, keyPrefix = '' }: BuildStepsOptions): BuildSteps {
  const t = dictionary.characterWizard;
  const resolved = useMemo(() => resolveBuild(data.build, content), [data.build, content]);
  const sheet = useMemo(() => deriveFromResolved(resolved, content), [resolved, content]);
  const issues = useMemo(() => validateResolved(resolved, content, rulesOptions), [resolved, content, rulesOptions]);
  const key = (name: string) => `${keyPrefix}${name}`;

  const stepProps: StepProps = { data, update, content, resolved, labels, t, dictionary };
  const openSlots = (filter: (slot: ChoiceSlot) => boolean) => resolved.slots.filter(filter).some((slot) => isSlotOpen(slot, resolved.picks));

  const classChildren: WizardStep<CharacterDraft>[] = [];
  if (resolved.slots.some(isSubclassSlot)) {
    classChildren.push({
      key: key('subclass'),
      label: t.steps.subclass,
      validate: () => (openSlots(isSubclassSlot) ? t.validation.subclassRequired : null),
      render: () => <StepSubclass {...stepProps} />,
    });
  }
  if (resolved.slots.some(isClassOptionSlot)) {
    classChildren.push({
      key: key('class-options'),
      label: t.steps.classOptions,
      validate: () => (openSlots(isClassOptionSlot) ? t.validation.choicesOpen : null),
      render: () => <StepClassOptions {...stepProps} />,
    });
  }
  if (resolved.slots.some(isClassSpellSlot)) {
    classChildren.push({
      key: key('spells'),
      label: t.steps.spells,
      validate: () => (openSlots(isClassSpellSlot) ? t.validation.choicesOpen : null),
      render: () => <StepSpells {...stepProps} spellcasting={sheet.spellcastingClasses} />,
    });
  }
  // Level and hit point problems block the class step with the engine's own message.
  const classIssue = issues.find(
    (issue) => issue.severity !== 'warning' && (issue.code.startsWith('level.') || issue.code.startsWith('hit-points.') || issue.code.startsWith('multiclass.')),
  );

  const classStep: WizardStep<CharacterDraft> = {
    key: key('class'),
    label: t.steps.class,
    validate: (draft) => (!draft.build.class ? t.validation.classRequired : classIssue ? labels.issue(classIssue) : null),
    children: classChildren,
    render: () => (
      <StepClass
        {...stepProps}
        maxLevel={rulesOptions.maxStartingLevel ?? MAX_LEVEL}
        campaignLimit={rulesOptions.maxStartingLevel !== undefined}
        allowRolledHitPoints={allowRolledHitPoints}
        allowMulticlass={rulesOptions.multiclass !== false}
        levelLocked={levelLocked}
        issues={issues}
      />
    ),
  };

  const originStep: WizardStep<CharacterDraft> = {
    key: key('origin'),
    label: t.steps.origin,
    validate: (draft) =>
      !draft.build.background ? t.validation.backgroundRequired : openSlots((slot) => slot.source === 'background') ? t.validation.choicesOpen : null,
    children: [
      {
        key: key('species'),
        label: t.steps.species,
        validate: (draft) =>
          !draft.build.species ? t.validation.speciesRequired : openSlots((slot) => slot.source === 'species') ? t.validation.choicesOpen : null,
        render: () => <StepSpecies {...stepProps} />,
      },
      {
        key: key('languages'),
        label: t.steps.languages,
        validate: () => (openSlots((slot) => slot.source === 'languages') ? t.validation.choicesOpen : null),
        render: () => <StepLanguages {...stepProps} />,
      },
    ],
    render: () => <StepBackground {...stepProps} />,
  };

  const abilitiesStep: WizardStep<CharacterDraft> = {
    key: key('abilities'),
    label: t.steps.abilities,
    validate: () =>
      issues.some((issue) => issue.severity !== 'warning' && (issue.code.startsWith('abilities.') || issue.code.startsWith('background-bonus.')))
        ? t.validation.abilitiesRequired
        : null,
    render: () => <StepAbilities {...stepProps} methods={rulesOptions.abilityMethods} />,
  };

  const alignmentStep: WizardStep<CharacterDraft> = { key: key('alignment'), label: t.steps.alignment, render: () => <StepAlignment {...stepProps} /> };

  const issueTarget = (issue: Issue): { step: string; selector: string | null } => {
    const path = issue.path ?? '';
    // The slot the path belongs to: exact id or the longest prefix.
    const slot = resolved.slots
      .filter((candidate) => path === candidate.id || path.startsWith(`${candidate.id}.`))
      .sort((a, b) => b.id.length - a.id.length)[0];
    if (slot) {
      const step = isSubclassSlot(slot)
        ? 'subclass'
        : isClassSpellSlot(slot)
          ? 'spells'
          : isClassOptionSlot(slot)
            ? 'class-options'
            : slot.source === 'background'
              ? 'origin'
              : slot.source === 'species'
                ? 'species'
                : slot.source === 'languages'
                  ? 'languages'
                  : 'class';
      return { step: key(step), selector: `#${slotAnchorId(slot.id)}` };
    }
    if (path.startsWith('abilities') || path.startsWith('backgroundBonus') || issue.code.startsWith('background-bonus.')) return { step: key('abilities'), selector: null };
    if (path === 'background') return { step: key('origin'), selector: null };
    if (path === 'species') return { step: key('species'), selector: null };
    if (path.startsWith('multiclass')) return { step: key('class'), selector: '#multiclass' };
    return { step: key('class'), selector: null };
  };

  return { resolved, sheet, issues, classStep, originStep, abilitiesStep, alignmentStep, issueTarget };
}

/** Open points and warnings with a jump to the step that fixes them */
export function BuildIssues({
  issues,
  labels,
  t,
  issueTarget,
  stepLabels,
  goTo,
}: {
  issues: Issue[];
  labels: RulesLabels;
  t: TranslationDictionary['characterWizard']['summaryStep'];
  issueTarget: BuildSteps['issueTarget'];
  stepLabels: ReadonlyMap<string, string>;
  goTo: (key: string) => void;
}) {
  const open = issues.filter((issue) => issue.severity !== 'warning');
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  // One entry per message and place; the same problem in one slot counts once.
  const todos = [
    ...new Map(
      open.map((issue) => {
        const target = issueTarget(issue);
        const message = labels.issue(issue);
        return [`${message}|${target.selector ?? target.step}`, { message, target }] as const;
      }),
    ).values(),
  ];
  return (
    <>
      {todos.length === 0 ? (
        <Alert tone="success">{t.ready}</Alert>
      ) : (
        <section className="rounded-xl border border-warning-line bg-warning-surface p-4 space-y-3" aria-labelledby="summary-issues">
          <div>
            <h3 id="summary-issues" className="flex items-center gap-2 text-sm font-semibold text-warning">
              <Icon name="warning" />
              {t.issuesTitle}
            </h3>
            <p className="text-xs text-fg-secondary mt-1">{t.issuesText}</p>
          </div>
          <ol className="space-y-2">
            {todos.map(({ message, target }) => (
              <li key={`${message}|${target.selector ?? target.step}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm text-fg">{message}</p>
                  <p className="text-2xs text-fg-muted">{formatMessage(t.inStep, { step: stepLabels.get(target.step) ?? target.step })}</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    goTo(target.step);
                    if (target.selector) focusTarget(target.selector);
                  }}
                >
                  <span>{t.fix}</span>
                  <Icon name="arrow-right" />
                </Button>
              </li>
            ))}
          </ol>
        </section>
      )}
      {warnings.length > 0 && (
        <Alert tone="info">
          <span className="block font-semibold mb-1">{t.warningsTitle}</span>
          <ul className="list-disc pl-5 space-y-0.5">
            {[...new Set(warnings.map(labels.issue))].map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Alert>
      )}
    </>
  );
}

/** Labels of a step list and all its sub steps, by key */
export const stepLabelsOf = <T,>(steps: readonly WizardStep<T>[]): Map<string, string> =>
  new Map(steps.flatMap((step) => [step, ...(step.children ?? [])]).map((step) => [step.key, step.label]));

/**
 * Embeds character draft steps in a wizard over another data type. The
 * steps render from their own closures; `view` maps the outer draft for
 * validation and the step context.
 */
export function embedSteps<TOuter>(
  steps: readonly WizardStep<CharacterDraft>[],
  view: (outer: TOuter) => CharacterDraft,
  update: (patch: Partial<CharacterDraft>) => void,
): WizardStep<TOuter>[] {
  return steps.map((step) => ({
    ...step,
    validate: step.validate ? (outer: TOuter) => step.validate!(view(outer)) : undefined,
    children: step.children ? embedSteps(step.children, view, update) : undefined,
    render: (context: WizardStepContext<TOuter>) => step.render({ data: view(context.data), update, goTo: context.goTo }),
  }));
}
