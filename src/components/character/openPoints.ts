/**
 * The lines of the quiet card on one's own sheet (`OpenChoices`): a choice
 * nobody has made yet, or one that doesn't fit, each with what is the matter
 * in plain words. Something chosen twice names both places it comes from
 * where they are known. Other points keep the words of `describeProblem`.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/openChoices';
import type { ResolvedBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { slotOfPath, type Problem } from '../../lib/rules/srd521/problems';
import { blockingSource, takenOptions, type TakenSource } from '../../lib/rules/srd521/sources';
import type { ChoiceSlot, Issue } from '../../lib/rules/srd521/types';
import { formatMessage } from '../../lib/ui/format';
import type { ProblemText } from '../campaign/players/problemText';
import type { RulesLabels } from './labels';

export interface OpenPoint {
  key: string;
  title: string;
  text: string;
  /** Nothing chosen yet, or something that doesn't fit */
  kind: 'open' | 'fix';
}

const TWICE: ReadonlySet<string> = new Set(['choice.already-proficient', 'spell.already-known', 'choice.duplicate']);

export function openPoint(problem: Problem, issues: readonly Issue[], resolved: ResolvedBuild, content: RulesContent, labels: RulesLabels, dictionary: TranslationDictionary, lang: string, about: ProblemText): OpenPoint {
  const t = dictionary.openChoices;
  const { issue } = problem;
  const key = `${issue.code}|${issue.path ?? ''}`;
  const kind = issue.severity === 'incomplete' ? 'open' : 'fix';
  const slot = slotOfPath(resolved.slots, issue.path ?? '');
  if (!slot) return { key, kind, title: about.title, text: [about.text, about.meaning].filter(Boolean).join(' ') };

  const { title, source } = labels.slotParts(slot);
  const picks = resolved.build.choices[slot.id] ?? [];
  if (issue.code === 'choice.incomplete') {
    const texts = source ? t.from : t.plain;
    const picked = resolved.picks.get(slot.id)?.length ?? 0;
    return { key, kind, title, text: formatMessage(slot.count === 1 ? texts.one : picked === 0 ? texts.none : texts.some, { source: source ?? '', count: slot.count, picked }) };
  }

  const values = issues.flatMap((other) => (other.code === issue.code && other.path === issue.path && typeof other.params?.value === 'string' ? [other.params.value] : []));
  const named = [...new Set(values.length > 0 ? values : picks.filter((pick, index) => picks.indexOf(pick) !== index))];
  const names = new Intl.ListFormat(lang, { type: 'conjunction' }).format(named.map((value) => formatMessage(t.quoted, { name: labels.pick(slot, value, resolved) })));
  if (TWICE.has(issue.code) && named.length > 0) {
    const other = named.length === 1 ? sourceName(blockingSource(takenOptions(resolved, content), slot, named[0]), resolved, labels) : null;
    const text = source && other && other !== source ? formatMessage(t.twiceFrom, { names, source, other }) : formatMessage(t.twice, { names });
    return { key, kind, title, text: `${text} ${t.otherInstead}` };
  }
  if (issue.code === 'choice.invalid' && named.length > 0) return { key, kind, title, text: `${formatMessage(named.length === 1 ? t.notOffered.one : t.notOffered.several, { names })} ${t.otherInstead}` };
  if (issue.code === 'choice.too-many') return { key, kind, title, text: formatMessage(t.tooMany, { picked: picks.length, count: slot.count }) };
  return { key, kind, title, text: [about.text, about.meaning].filter(Boolean).join(' ') };
}

/** The class, feature, background, ... that gives a taken option; null where the build doesn't say it */
function sourceName(source: TakenSource | null, resolved: ResolvedBuild, labels: RulesLabels): string | null {
  if (!source || source.kind === 'always-prepared') return null;
  if (source.kind === 'slot') {
    const slot: ChoiceSlot | undefined = resolved.slots.find((candidate) => candidate.id === source.slotId);
    return slot ? labels.slotParts(slot).source : null;
  }
  const entries = [...resolved.classes.flatMap((cls) => [cls.entry, cls.subclass]), resolved.species, resolved.background, ...resolved.feats.map((feat) => feat.entry)];
  const entry = entries.find((candidate) => candidate?.ref === source.ref);
  return entry ? labels.text(entry.name) || null : null;
}
