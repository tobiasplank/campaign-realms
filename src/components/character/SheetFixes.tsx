/**
 * Open points on one's own sheet, each with what doesn't fit and a button
 * that solves it. The increases of the background are chosen right here,
 * with the values before and after; everything else opens the step of the
 * wizard where it is chosen.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/players';
import { describeProblem } from '../campaign/players/problemText';
import { issueTarget } from '../../lib/characters/wizardChecklist';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { fittingIncreases, isIncreaseChoice } from '../../lib/rules/srd521/increases';
import { characterProblems, isAsked } from '../../lib/rules/srd521/problems';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { validateResolved, type RulesOptions } from '../../lib/rules/srd521/validate';
import IncreaseChoice from './IncreaseChoice';
import type { RulesLabels } from './labels';

interface SheetFixesProps {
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
  /** Stores the changed build and shows the message */
  save: (next: CharacterBuild, message: string) => Promise<void>;
}

export default function SheetFixes({ build, content, options, labels, dictionary, lang, editHref, needsApproval, handled, save }: SheetFixesProps) {
  const t = dictionary.characters.fixes;
  const { resolved, issues, problems } = useMemo(() => {
    const resolved = resolveBuild(build, content);
    const issues = validateResolved(resolved, content, options);
    return { resolved, issues, problems: characterProblems(resolved, issues) };
  }, [build, content, options]);
  const allowed = resolved.background?.data.abilityScores ?? [];
  const base = build.abilities?.base ?? null;
  const [increases, setIncreases] = useState(() => fittingIncreases(build.backgroundBonus, allowed, base));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const complete = isIncreaseChoice(increases, allowed, base);
  const apply = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await save({ ...build, backgroundBonus: increases }, needsApproval ? t.savedApproval : t.saved);
    } catch (err) {
      console.error('[characters] Saving a fixed sheet failed:', err);
      setFailed(true);
      setBusy(false);
    }
  };
  // Several issues of the increases are one choice
  const open = problems.filter((problem) => !isAsked(problem, handled));
  const increaseProblem = open.find((problem) => problem.issue.path === 'backgroundBonus');
  const points = open.filter((problem) => problem.issue.path !== 'backgroundBonus' || problem === increaseProblem);
  if (points.length === 0) return null;

  return (
    <section className="space-y-4 rounded-xl border border-warning-line realm-surface p-5" aria-labelledby="sheet-fixes-title">
      <h2 id="sheet-fixes-title" className="flex items-center gap-2 font-serif text-lg font-bold text-heading">
        <Icon name="alert-circle" className="text-warning" />
        {t.title}
      </h2>
      <ul className="space-y-3">
        {points.map((problem) => {
          const about = describeProblem(problem.issue, issues, resolved, labels, dictionary, lang);
          return (
            <li key={`${problem.issue.code}|${problem.issue.path}`} className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-fg">{about.title}</h3>
                <p className="text-sm text-fg-secondary">{[about.text, about.meaning].filter(Boolean).join(' ')}</p>
              </div>
              {problem === increaseProblem ? (
                <>
                  <IncreaseChoice resolved={resolved} content={content} value={increases} labels={labels} dictionary={dictionary} onChange={setIncreases} />
                  {failed && <p className="text-sm text-danger">{t.failed}</p>}
                  <div className="flex flex-wrap items-center gap-3">
                    <Button variant="primary" size="sm" icon="check" busy={busy} disabled={!complete || busy} onClick={() => void apply()}>
                      {t.apply}
                    </Button>
                    {(!complete || needsApproval) && <span className="text-xs text-fg-muted">{complete ? t.approvalNote : t.incomplete}</span>}
                  </div>
                </>
              ) : (
                <a className="realm-btn realm-btn--secondary realm-btn--sm" href={`${editHref}?step=${issueTarget(problem.issue, resolved).step}`}>
                  <Icon name="arrow-right" />
                  {problem.issue.severity === 'incomplete' ? t.choose : t.change}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
