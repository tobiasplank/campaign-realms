/**
 * Open points on one's own sheet, a card each: what doesn't fit and a button
 * that solves it, and in one quiet list what nobody has chosen yet
 * (`OpenChoices`). The increases of the background are chosen right here;
 * everything else opens the step of the wizard where it is chosen. What a DM
 * role allows is no open point, the sheet only mentions it.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/players';
import { describeProblem } from '../campaign/players/problemText';
import { splitProblems } from '../../lib/characters/allowances';
import { issueTarget, type ChecklistStep } from '../../lib/characters/wizardChecklist';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { characterProblems, isAsked } from '../../lib/rules/srd521/problems';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { validateResolved, type RulesOptions } from '../../lib/rules/srd521/validate';
import { formatMessage } from '../../lib/ui/format';
import { storeHandoff, takeHandoff } from '../../lib/ui/handoff';
import IncreaseQuestions from './IncreaseQuestions';
import type { RulesLabels } from './labels';
import OpenChoices from './OpenChoices';
import PointCard from './PointCard';
import { useAllowances } from './useAllowances';
import { increaseAction, useIncreases } from './useIncreases';

interface SheetFixesProps {
  characterId: string;
  build: CharacterBuild;
  content: RulesContent;
  options: RulesOptions;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  editHref: string;
  /** In a campaign the DM approves the changed sheet */
  needsApproval: boolean;
  /** Points the DM's proposal shows with its answer; they stand there only */
  handled: ReadonlySet<string>;
  /** Stores the changed build and loads the page again; without a message this view says itself what happened */
  save: (next: CharacterBuild, message: string | null) => Promise<void>;
}

const DONE_MAX = 500;
/** The page loads again after a save: what it then says is done */
const doneTarget = (characterId: string) => `sheet-fixed:${characterId}`;

export default function SheetFixes({ characterId, build, content, options, labels, dictionary, lang, editHref, needsApproval, handled, save }: SheetFixesProps) {
  const t = dictionary.characters.fixes;
  const allowances = useAllowances();
  const { resolved, issues, problems, allowed } = useMemo(() => {
    const resolved = resolveBuild(build, content);
    const issues = validateResolved(resolved, content, options);
    const { open, allowed } = splitProblems(characterProblems(resolved, issues, content), issues, resolved, allowances.points);
    return { resolved, issues, problems: open, allowed };
  }, [build, content, options, allowances]);
  const question = useIncreases(resolved);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [done] = useState(() => takeHandoff(doneTarget(characterId), DONE_MAX));

  const apply = async () => {
    if (!question.value) return;
    setBusy(true);
    setFailed(false);
    const scores = question.changed.map(({ ability, score }) => `${labels.ability(ability)} ${score}`).join(', ');
    const target = doneTarget(characterId);
    storeHandoff(target, [scores && formatMessage(t.done, { scores }), needsApproval && t.doneApproval].filter(Boolean).join(' ') || t.doneTitle, DONE_MAX);
    try {
      await save({ ...build, backgroundBonus: question.value }, null);
    } catch (err) {
      console.error('[characters] Saving a fixed sheet failed:', err);
      takeHandoff(target, DONE_MAX);
      setFailed(true);
      setBusy(false);
    }
  };
  const textOf = (problem: (typeof problems)[number]) => describeProblem(problem.issue, issues, resolved, labels, dictionary, lang, { kind: 'own' });
  const toWizard = (step: ChecklistStep, label: string) => (
    <a className="realm-btn realm-btn--primary realm-btn--md" href={`${editHref}?step=${step}`}>
      <Icon name="arrow-right" />
      {label}
    </a>
  );
  const points = problems.filter((problem) => !isAsked(problem, handled));
  const slotOf = (problem: (typeof problems)[number]) => (problem.issue.code === 'choice.incomplete' ? resolved.slots.find((slot) => slot.id === problem.slotId) : undefined);
  const choices = points.flatMap((problem) => {
    const slot = slotOf(problem);
    return slot ? [{ slot, picked: resolved.picks.get(slot.id)?.length ?? 0, href: `${editHref}?step=${issueTarget(problem.issue, resolved).step}` }] : [];
  });

  return (
    <>
      {done && <PointCard settled title={problems.length === 0 ? t.doneTitle : t.donePartTitle} text={done} />}
      {problems.length > 0 && allowances.unknown && <Alert tone="warning">{t.allowedUnknown}</Alert>}
      {points.filter((problem) => !slotOf(problem)).map((problem) => {
        const about = textOf(problem);
        return (
          <PointCard key={`${problem.issue.code}|${problem.issue.path}`} title={about.headline} text={[about.text, about.meaning].filter(Boolean).join(' ')}>
            {problem.issue.path === 'backgroundBonus' && question.stuck ? (
              <>
                <IncreaseQuestions question={question} labels={labels} dictionary={dictionary} lang={lang} />
                {toWizard(question.stuck.step, t.change)}
              </>
            ) : problem.issue.path === 'backgroundBonus' ? (
              <>
                <IncreaseQuestions question={question} labels={labels} dictionary={dictionary} lang={lang} />
                {failed && <Alert tone="danger">{t.failed}</Alert>}
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="primary" icon="check" busy={busy} disabled={!question.value || busy} onClick={() => void apply()}>
                    {increaseAction(question, labels, dictionary, lang)}
                  </Button>
                  {question.value && needsApproval && <span className="text-xs text-fg-muted">{t.approvalNote}</span>}
                </div>
              </>
            ) : (
              toWizard(issueTarget(problem.issue, resolved).step, problem.issue.severity === 'incomplete' ? t.choose : t.change)
            )}
          </PointCard>
        );
      })}
      {choices.length > 0 && <OpenChoices choices={choices} labels={labels} dictionary={dictionary} />}
      {allowed.length > 0 && (
        <p className="flex items-start gap-2 text-xs text-fg-muted">
          <Icon name="check" className="mt-0.5 shrink-0" />
          {formatMessage(t.allowed, { points: allowed.map((problem) => textOf(problem).title).join(', ') })}
        </p>
      )}
    </>
  );
}
