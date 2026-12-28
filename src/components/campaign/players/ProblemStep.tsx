/**
 * What a DM role can propose for one open point of a sheet: the increases of
 * the background, another option, a lower level, picks to remove, content of
 * the catalog or new content. `ProblemStep` is the point as a step of the
 * wizard for several points; `PointDecision.tsx` shows a single one.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import OptionCard from '../../base/OptionCard';
import SearchField from '../../base/SearchField';
import TextField from '../../base/TextField';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import DifferenceTable from '../../character/DifferenceTable';
import IncreaseQuestions from '../../character/IncreaseQuestions';
import type { RulesLabels } from '../../character/labels';
import { sheetDifferences } from '../../character/proposalText';
import { increaseAction, useIncreases, type IncreaseQuestion } from '../../character/useIncreases';
import type { CatalogEntry } from '../../../lib/catalog/model';
import { replaceField, type ProblemTarget } from '../../../lib/characters/campaignCheck';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { deriveCharacterSheet } from '../../../lib/rules/srd521/derive';
import { increasesFrom, NO_PICKS, onlyWay, openIncreases } from '../../../lib/rules/srd521/increases';
import type { CharacterSheetSection } from '../../../lib/rules/srd521/parse';
import { applyChange, PROPOSAL_LIMITS, type BuildChange, type ProposalItem } from '../../../lib/rules/srd521/proposals';
import { formatMessage } from '../../../lib/ui/format';
import type { ProblemText } from './problemText';

const MAX_OPTIONS_SHOWN = 60;

/** The sheet and what the campaign can offer for it */
export interface Offered {
  sheet: CharacterSheetSection;
  offer: { content: RulesContent; resolved: ReturnType<typeof resolveBuild>; pending: Set<string> };
}

export interface ProblemChoiceProps {
  target: ProblemTarget;
  item: ProposalItem | undefined;
  question: IncreaseQuestion;
  session: Offered;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  /** Catalog suggestions for a choice from a previous campaign */
  catalog: { entries: { entry: CatalogEntry; same: boolean; campaign: string }[]; copying: string | null; onCopy: (entry: CatalogEntry) => void } | null;
  /** Link to the content wizard; `remember` hands the former name over on click (never in the URL) */
  create: { href: string; remember: () => void } | null;
  onChange: (change: BuildChange | null, comment: string) => void;
}

/** The questions about the increases, opened with what a stored proposal says */
export const useProposedIncreases = (session: Offered, item: ProposalItem | undefined): IncreaseQuestion =>
  useIncreases(session.offer.resolved, item?.change.kind === 'background-bonus' ? item.change.bonus : null);

export function ProblemChoice({ target, item, question, session, labels, dictionary, lang, catalog, create, onChange }: ProblemChoiceProps) {
  const t = dictionary.takeover;
  const clearSearch = dictionary.ui.clearSearch;
  const [query, setQuery] = useState('');
  const comment = item?.comment ?? '';
  const selected = item?.change;
  const offer = session.offer;

  const optionName = (value: string) =>
    target.kind === 'field' ? labels.entry(target.field, value) : target.kind === 'pick' ? labels.pick(target.slot, value, offer.resolved) : value;
  const options = target.kind === 'field' || target.kind === 'pick' ? target.options : [];
  const filtered = options.filter((value) => optionName(value).toLowerCase().includes(query.trim().toLowerCase())).slice(0, MAX_OPTIONS_SHOWN);
  const current =
    target.kind === 'field' ? (target.current ? labels.entry(target.field, target.current) : t.nothingChosen) : target.kind === 'pick' ? (target.from ? labels.pick(target.slot, target.from, offer.resolved) : t.nothingChosen) : null;
  const isSelected = (value: string) =>
    selected !== undefined && ((selected.kind === 'field' && selected.to === value) || (selected.kind === 'pick' && selected.to === value));
  const choose = (value: string) => {
    if (target.kind === 'field') onChange(replaceField(session.sheet.build, offer.content, target.field, value), comment);
    if (target.kind === 'pick') onChange({ kind: 'pick', slotId: target.slot.id, from: target.from, to: value }, comment);
  };

  const asked: IncreaseQuestion = {
    ...question,
    // A half changed choice is none: the former one must not be sent instead
    setPicks: (picks) => {
      question.setPicks(picks);
      const bonus = increasesFrom(question.repair, picks, question.allowed, question.base);
      const kept = selected?.kind === 'background-bonus' ? comment : '';
      if (bonus) onChange({ kind: 'background-bonus', bonus }, kept);
      else if (selected?.kind === 'background-bonus') onChange(null, '');
    },
  };

  return (
    <>
      {current !== null && (
        <p className="text-sm text-fg-secondary">
          <span className="text-fg-muted">{t.current}: </span>
          {current}
        </p>
      )}
      {target.kind === 'increases' && <IncreaseQuestions question={asked} labels={labels} dictionary={dictionary} lang={lang} />}
      {target.kind === 'level' && (
        <OptionCard
          title={formatMessage(t.levelTo, { level: target.to })}
          description={t.levelHint}
          checked={selected?.kind === 'level'}
          onSelect={() => onChange({ kind: 'level', to: target.to }, comment)}
        />
      )}
      {target.kind === 'remove' && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fg">{t.removeTitle}</h3>
          <p className="text-xs text-fg-muted">{formatMessage(t.removeHint, { count: target.count })}</p>
          <div role="group" aria-label={t.removeTitle} className="grid gap-2 sm:grid-cols-2">
            {target.picks.map((value) => {
              const removed = selected?.kind === 'remove' ? selected.picks : [];
              const checked = removed.includes(value);
              return (
                <OptionCard
                  key={value}
                  role="checkbox"
                  title={labels.pick(target.slot, value, offer.resolved)}
                  checked={checked}
                  disabled={!checked && removed.length >= target.count}
                  onSelect={() => {
                    const next = checked ? removed.filter((pick) => pick !== value) : [...removed, value];
                    onChange(next.length > 0 ? { kind: 'remove', slotId: target.slot.id, picks: next } : null, comment);
                  }}
                />
              );
            })}
          </div>
        </section>
      )}
      {(target.kind === 'field' || target.kind === 'pick') && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fg">{t.alternative}</h3>
          {options.length > 8 && <SearchField value={query} onChange={setQuery} placeholder={t.search} label={t.search} hideLabel clearLabel={clearSearch} />}
          {options.length === 0 ? (
            <p className="text-xs text-fg-muted">{t.noOptions}</p>
          ) : (
            <div role="radiogroup" aria-label={t.alternative} className="grid gap-2 sm:grid-cols-2">
              {filtered.map((value) => (
                <OptionCard
                  key={value}
                  title={optionName(value)}
                  checked={isSelected(value)}
                  onSelect={() => choose(value)}
                  hint={offer.pending.has(value) ? t.unlocksForCharacter : undefined}
                />
              ))}
            </div>
          )}
        </section>
      )}
      {catalog && catalog.entries.length > 0 && (
        <section className="space-y-2 rounded-lg border border-line-subtle bg-surface-sunken p-3">
          <h3 className="text-sm font-semibold text-fg">{t.catalogTitle}</h3>
          <p className="text-xs text-fg-muted">{t.catalogHint}</p>
          <ul className="space-y-2">
            {catalog.entries.map(({ entry, same, campaign }) => (
              <li key={entry.contentId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-fg">{labels.text(entry.name)}</p>
                  <p className="text-2xs text-fg-muted">{[formatMessage(t.catalogFrom, { campaign }), same ? t.catalogSame : null].filter(Boolean).join(' · ')}</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon="copy"
                  busy={catalog.copying === entry.contentId}
                  disabled={catalog.copying !== null}
                  onClick={() => catalog.onCopy(entry)}
                >
                  {t.catalogCopy}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {create && (
        <a className="realm-btn realm-btn--ghost realm-btn--sm" href={create.href} onClick={create.remember}>
          <Icon name="plus" />
          {t.createNew}
        </a>
      )}
    </>
  );
}

interface ProblemStepProps extends Omit<ProblemChoiceProps, 'question'> {
  about: ProblemText;
  player: string;
  /** The DM decided to leave the point as it is */
  kept: boolean;
  onKeep: (kept: boolean) => void;
}

export default function ProblemStep({ about, player, kept, onKeep, ...choice }: ProblemStepProps) {
  const { target, item, session, labels, dictionary, lang, onChange } = choice;
  const t = dictionary.takeover;
  const question = useProposedIncreases(session, item);
  const comment = item?.comment ?? '';
  const selected = item?.change;
  const stored = session.sheet.build;
  const content = session.offer.content;
  const differences =
    selected?.kind === 'background-bonus' ? sheetDifferences(deriveCharacterSheet(stored, content), deriveCharacterSheet(applyChange(stored, selected), content), labels, dictionary) : [];
  // Only one way is left: it still has to be chosen
  const { repair, picks, allowed, base } = question;
  const only = target.kind === 'increases' && onlyWay(openIncreases(repair, picks.even), repair.kept, allowed, base) ? question.value : null;

  return (
    <div className="space-y-5">
      <WizardStepHeader title={about.headline} description={[about.text, about.meaning].filter(Boolean).join(' ')} />
      <ProblemChoice {...choice} question={question} />
      {only && (
        <OptionCard
          title={increaseAction(question, labels, dictionary, lang)}
          checked={selected?.kind === 'background-bonus'}
          onSelect={() => onChange({ kind: 'background-bonus', bonus: only }, comment)}
        />
      )}
      <DifferenceTable differences={differences} t={dictionary.proposals} />
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-fg">{target.kind === 'note' ? t.decide : t.orElse}</h3>
        <div role="radiogroup" aria-label={t.decide} className="grid gap-2 sm:grid-cols-2">
          {about.keepable && (
            <OptionCard
              title={t.keep}
              description={formatMessage(t.keepHint, { player })}
              icon="check"
              checked={kept}
              onSelect={() => {
                question.setPicks(NO_PICKS);
                onKeep(true);
              }}
            />
          )}
          <OptionCard
            title={formatMessage(t.leaveToPlayer, { player })}
            description={formatMessage(t.leaveHint, { player })}
            icon="user"
            checked={selected?.kind === 'note'}
            onSelect={() => {
              question.setPicks(NO_PICKS);
              onChange({ kind: 'note' }, comment || about.ask);
            }}
          />
        </div>
      </section>
      {(selected || kept) && (
        <Button
          variant="ghost"
          size="sm"
          icon="close"
          onClick={() => {
            question.setPicks(NO_PICKS);
            if (kept) onKeep(false);
            else onChange(null, '');
          }}
        >
          {t.clear}
        </Button>
      )}
      {selected && <TextField label={formatMessage(t.comment, { player })} value={comment} rows={2} maxLength={PROPOSAL_LIMITS.comment} onChange={(value) => onChange(selected, value)} />}
    </div>
  );
}
