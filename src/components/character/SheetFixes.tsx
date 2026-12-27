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
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { fittingIncreases, isIncreaseChoice } from '../../lib/rules/srd521/increases';
import { characterProblems } from '../../lib/rules/srd521/problems';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { validateResolved, type RulesOptions } from '../../lib/rules/srd521/validate';
import DifferenceTable from './DifferenceTable';
import IncreasePicker from './IncreasePicker';
import type { RulesLabels } from './labels';
import { sheetDifferences } from './proposalText';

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
  /** Stores the changed build and shows the message */
  save: (next: CharacterBuild, message: string) => Promise<void>;
}

export default function SheetFixes({ build, content, options, labels, dictionary, lang, editHref, needsApproval, save }: SheetFixesProps) {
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
  if (problems.length === 0) return null;

  const complete = isIncreaseChoice(increases, allowed, base);
  const next = { ...build, backgroundBonus: increases };
  const differences = complete ? sheetDifferences(deriveCharacterSheet(build, content), deriveCharacterSheet(next, content), labels, dictionary) : [];
  const apply = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await save(next, needsApproval ? t.savedApproval : t.saved);
    } catch (err) {
      console.error('[characters] Saving a fixed sheet failed:', err);
      setFailed(true);
      setBusy(false);
    }
  };
  // Several issues of the increases are one choice
  const increaseProblem = problems.find((problem) => problem.issue.path === 'backgroundBonus');
  const points = problems.filter((problem) => problem.issue.path !== 'backgroundBonus' || problem === increaseProblem);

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
                  <IncreasePicker allowed={allowed} value={increases} base={base} labels={labels} t={dictionary.characterWizard.abilitiesStep} onChange={setIncreases} />
                  <DifferenceTable differences={differences} t={dictionary.proposals} />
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
