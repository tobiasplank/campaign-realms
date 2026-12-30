/**
 * Open points on one's own sheet. The increases of the background have a card
 * of their own, they are chosen right here; everything else, missing or not
 * fitting, stands in one quiet list (`OpenChoices`) that opens the step of
 * the wizard where it is chosen. What a DM role allows is no open point, the
 * sheet only mentions it.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/characterWizard';
import { describeProblem } from '../campaign/players/problemText';
import { splitProblems } from '../../lib/characters/allowances';
import { issueHref } from '../../lib/characters/wizardChecklist';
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
import { openPoint } from './openPoints';
import PointCard from './PointCard';
import { useAllowances } from './useAllowances';
import { increaseAction, useIncreases } from './useIncreases';
import styles from '../../styles/increase.late.css?url';

// The rows of IncreaseQuestions.tsx
export { styles };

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
  const points = problems.filter((problem) => !isAsked(problem, handled));
  const increases = points.find((problem) => problem.issue.path === 'backgroundBonus');
  const aboutIncreases = increases && textOf(increases);
  const others = points
    .filter((problem) => problem !== increases)
    .map((problem) => ({ ...openPoint(problem, issues, resolved, content, labels, dictionary, lang, textOf(problem)), href: issueHref(editHref, problem.issue, resolved) }));

  return (
    <>
      {done && <PointCard settled title={problems.length === 0 ? t.doneTitle : t.donePartTitle} text={done} />}
      {problems.length > 0 && allowances.unknown && <Alert tone="warning">{t.allowedUnknown}</Alert>}
      {aboutIncreases && (
        <PointCard title={aboutIncreases.headline} text={[aboutIncreases.text, aboutIncreases.meaning].filter(Boolean).join(' ')}>
          <IncreaseQuestions question={question} labels={labels} dictionary={dictionary} lang={lang} />
          {question.stuck ? (
            <a className="realm-btn realm-btn--primary realm-btn--md" href={`${editHref}?step=${question.stuck.step}`}>
              <Icon name="arrow-right" />
              {t.change}
            </a>
          ) : (
            <>
              {failed && <Alert tone="danger">{t.failed}</Alert>}
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" icon="check" busy={busy} disabled={!question.value || busy} onClick={() => void apply()}>
                  {increaseAction(question, labels, dictionary, lang)}
                </Button>
                {question.value && needsApproval && <span className="text-xs text-fg-muted">{t.approvalNote}</span>}
              </div>
            </>
          )}
        </PointCard>
      )}
      {others.length > 0 && <OpenChoices points={others} dictionary={dictionary} />}
      {allowed.length > 0 && (
        <p className="flex items-start gap-2 text-xs text-fg-muted">
          <Icon name="check" className="mt-0.5 shrink-0" />
          {formatMessage(t.allowed, { points: allowed.map((problem) => textOf(problem).title).join(', ') })}
        </p>
      )}
    </>
  );
}
