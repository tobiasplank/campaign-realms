/**
 * The build steps of the character wizard (class with subclass, options and
 * spells; origin with species and languages; abilities; alignment) and the
 * list of open points, shared by the character wizard and commoners with class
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
import '../../../i18n/parts/characterWizard';
import { formatMessage } from '../../../lib/ui/format';
import { focusTarget } from '../../../lib/ui/focusTarget';
import { isClassOptionSlot, isClassSpellSlot, isSlotOpen, isSubclassSlot, issueTarget as targetOf, slotAnchorId, wizardChecklist, type ChecklistItem } from '../../../lib/characters/wizardChecklist';
import { useAllowances } from '../useAllowances';
import { withoutAllowed } from '../../../lib/characters/allowances';
import { resolveBuild, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { deriveFromResolved } from '../../../lib/rules/srd521/derive';
import { freePlacesAsHints } from '../../../lib/rules/srd521/problems';
import { MAX_LEVEL, validateResolved, type RulesOptions } from '../../../lib/rules/srd521/validate';
import type { CharacterSheet, ChoiceSlot, Issue } from '../../../lib/rules/srd521/types';
import { useOptionPictures } from './optionPictures';
import type { RulesLabels } from '../labels';
import {
  StepBackground,
  StepClass,
  StepClassOptions,
  StepLanguages,
  StepSpecies,
  StepSpells,
  StepSubclass,
} from './StepContent';
import StepAbilities from './StepAbilities';
import { ChoiceHead } from './choice';
import { StepAlignment } from './alignment';
import type { CharacterDraft, StepProps } from './types';

export interface BuildStepsOptions {
  data: CharacterDraft;
  update: (patch: Partial<CharacterDraft>) => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  rulesOptions: RulesOptions;
  /** Hides the level and the class levels: complete characters gain levels by levelling up */
  levelLocked?: boolean;
  /** Portraits the draft gave up (`StepProps`) */
  pictures?: StepProps['pictures'];
  playerOnly?: StepProps['playerOnly'];
  /** Prefix of the step keys, when the steps join another wizard */
  keyPrefix?: string;
}

/** A checklist item whose step carries the wizard's key prefix */
export type WizardTask = Omit<ChecklistItem, 'step'> & { step: string };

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
  /** Every task of the build with its state (S5); `step` with prefix */
  checklist: WizardTask[];
}

export function useBuildSteps({ data, update, content, labels, dictionary, rulesOptions, levelLocked = false, pictures, playerOnly, keyPrefix = '' }: BuildStepsOptions): BuildSteps {
  // With the wizard, not with the step that shows them ([SEC-1])
  useOptionPictures();
  const t = dictionary.characterWizard;
  const resolved = useMemo(() => resolveBuild(data.build, content), [data.build, content]);
  const sheet = useMemo(() => deriveFromResolved(resolved, content), [resolved, content]);
  const { points: allowed } = useAllowances();
  const issues = useMemo(() => freePlacesAsHints(withoutAllowed(validateResolved(resolved, content, rulesOptions), resolved, allowed), resolved, content), [resolved, content, rulesOptions, allowed]);
  const checklist = useMemo(() => wizardChecklist(resolved, issues, data.name).map((item) => ({ ...item, step: `${keyPrefix}${item.step}` })), [resolved, issues, data.name, keyPrefix]);
  const key = (name: string) => `${keyPrefix}${name}`;

  const stepProps: StepProps = { data, update, content, resolved, labels, t, dictionary, pictures, playerOnly };
  // Picks are missing and the checklist asks for them: places among prepared spells may stay free
  const openSlots = (filter: (slot: ChoiceSlot) => boolean) => checklist.some(({ task, state }) => task.kind === 'slot' && state === 'open' && isSlotOpen(task.slot, resolved.picks) && filter(task.slot));

  const classChildren: WizardStep<CharacterDraft>[] = [];
  if (resolved.slots.some(isSubclassSlot)) {
    classChildren.push({
      key: key('subclass'),
      label: t.steps.subclass,
    noSearch: true,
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
    noSearch: true,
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
    group: t.groups.class,
    validate: (draft) => (!draft.build.class ? t.validation.classRequired : classIssue ? labels.issue(classIssue) : null),
    children: classChildren,
    render: () => (
      <StepClass
        {...stepProps}
        maxLevel={rulesOptions.maxStartingLevel ?? MAX_LEVEL}
        campaignLimit={rulesOptions.maxStartingLevel !== undefined}
        allowMulticlass={rulesOptions.multiclass !== false}
        levelLocked={levelLocked}
        issues={issues}
        hitPoints={data.build.abilities ? sheet.hitPoints.max : undefined}
      />
    ),
  };

  const originStep: WizardStep<CharacterDraft> = {
    key: key('origin'),
    label: t.steps.origin,
    group: t.groups.origin,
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
    noSearch: true,
    group: t.groups.abilities,
    validate: () => {
      const open = issues.filter((issue) => issue.severity !== 'warning');
      if (open.some((issue) => issue.code.startsWith('abilities.'))) return t.validation.abilitiesRequired;
      return open.some((issue) => issue.code.startsWith('background-bonus.')) ? t.validation.increasesRequired : null;
    },
    render: () => (
      <StepAbilities
        {...stepProps}
        methods={rulesOptions.abilityMethods}
        open={{ method: checklist.some((item) => item.id === 'method' && item.state === 'open'), increases: checklist.some((item) => item.id === 'increases' && item.state === 'open') }}
      />
    ),
  };

  const alignmentStep: WizardStep<CharacterDraft> = { key: key('alignment'), label: t.steps.alignment, noSearch: true, render: () => <StepAlignment {...stepProps} /> };

  const issueTarget = (issue: Issue): { step: string; selector: string | null } => {
    const target = targetOf(issue, resolved);
    return { step: key(target.step), selector: target.selector };
  };

  return { resolved, sheet, issues, classStep, originStep, abilitiesStep, alignmentStep, issueTarget, checklist };
}

/** Open points and warnings with a jump to the step that fixes them */
export function BuildIssues({
  issues,
  labels,
  t,
  issueTarget,
  resolved,
  stepLabels,
  goTo,
  missingName,
}: {
  issues: Issue[];
  labels: RulesLabels;
  t: TranslationDictionary['characterWizard']['summaryStep'];
  issueTarget: BuildSteps['issueTarget'];
  resolved: ResolvedBuild;
  stepLabels: ReadonlyMap<string, string>;
  goTo: (key: string) => void;
  /** Says that the name is missing, which the rules don't ask for */
  missingName?: string;
}) {
  const open = issues.filter((issue) => issue.severity !== 'warning');
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  // One entry per message and place; the same problem in one slot counts once.
  const todos = [
    ...new Map(
      open.map((issue) => {
        const target = issueTarget(issue);
        // A choice goes by its name; what is wrong with it stands beside, unless it only waits
        const slot = target.selector ? resolved.slots.find(({ id }) => `#${slotAnchorId(id)}` === target.selector) : undefined;
        const message = slot ? labels.slotTitle(slot) : labels.issue(issue);
        const detail = slot && !isSlotOpen(slot, resolved.picks) ? labels.issue(issue) : null;
        return [`${message}|${target.selector ?? target.step}`, { message, detail, target }] as const;
      }),
    ).values(),
    ...(missingName ? [{ message: missingName, detail: null, target: { step: 'details', selector: null } }] : []),
  ];
  const hints = [...new Set(warnings.map(labels.issue))];
  return (
    <>
      {todos.length === 0 ? (
        <Alert tone="success">{t.ready}</Alert>
      ) : (
        <section className="space-y-3" aria-labelledby="summary-issues">
          <ChoiceHead id="summary-issues" title={t.issuesTitle} hint={t.issuesText} />
          <ol className="realm-surface realm-list-rule px-4">
            {todos.map(({ message, detail, target }) => (
              <li key={`${message}|${target.selector ?? target.step}`} className="flex items-center gap-3 py-2">
                <Icon name="circle" className="shrink-0 text-warning" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-fg hyphens-auto break-words">{message}</p>
                  {detail && <p className="text-xs text-fg">{detail}</p>}
                  <p className="text-xs text-fg-secondary">{formatMessage(t.inStep, { step: stepLabels.get(target.step) ?? target.step })}</p>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    goTo(target.step);
                    if (target.selector) focusTarget(target.selector);
                  }}
                >
                  {t.fix}
                </Button>
              </li>
            ))}
          </ol>
        </section>
      )}
      {hints.length > 0 && (
        <section className="space-y-3" aria-label={t.warningsTitle}>
          <ChoiceHead title={t.warningsTitle} hint={t.warningsText} />
          <ul className="realm-surface realm-list-rule px-4">
            {hints.map((message) => (
              <li key={message} className="flex gap-3 py-3 text-sm text-fg">
                <Icon name="info" className="mt-0.5 shrink-0 text-fg-secondary" />
                <span className="min-w-0 hyphens-auto break-words">{message}</span>
              </li>
            ))}
          </ul>
        </section>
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
