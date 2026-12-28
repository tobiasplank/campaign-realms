/**
 * Open points of a sheet in words (the player's sheet, the DM's page for one
 * character, player list, review). The rules engine reports codes; here the
 * point names what stands on the sheet, what the rules expect and what that
 * means for play. A `voice` speaks to the player or names the character to a
 * DM role; without one the sentences are neutral, as a point sent to the
 * player carries them. The wizard keeps its own texts (`labels.issue`).
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/players';
import type { ResolvedBuild } from '../../../lib/rules/srd521/choices';
import { finalAbilityScores } from '../../../lib/rules/srd521/abilities';
import { slotOfPath } from '../../../lib/rules/srd521/problems';
import type { Issue } from '../../../lib/rules/srd521/types';
import { ABILITIES, type Ability } from '../../../lib/srd/vocabulary';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesLabels } from '../../character/labels';

type PointTexts = TranslationDictionary['takeover']['points'];
type Meaning = keyof PointTexts['meaning'];

export interface ProblemText {
  /** The part of the sheet, short enough for a list of steps */
  title: string;
  /** What is the matter in one line */
  headline: string;
  /** What stands on the sheet and what the rules expect */
  text: string;
  /** What it means for the sheet; null where the point itself says it */
  meaning: string | null;
  /** A comment to start from when the player should change it */
  ask: string;
  /** A DM may leave it as it is: a rule the group plays differently, no missing choice */
  keepable: boolean;
}

/** Who reads the point: the character's player, or a DM role to whom the character is named */
export type ProblemVoice = { kind: 'own' } | { kind: 'dm'; name: string };

const MEANINGS: Readonly<Record<string, Meaning>> = {
  'content.unknown': 'ignored',
  'content.homebrew-not-allowed': 'counts',
  'level.not-allowed': 'counts',
  'level.not-earned': 'counts',
  'multiclass.not-allowed': 'counts',
  'multiclass.prerequisite': 'counts',
  'abilities.method-not-allowed': 'counts',
  'abilities.not-standard-array': 'counts',
  'abilities.point-buy-range': 'counts',
  'abilities.point-buy-over-budget': 'counts',
  'abilities.rolls-invalid': 'counts',
  'abilities.rolls-mismatch': 'counts',
  'choice.not-enough-options': 'open',
  'choice.too-many': 'surplus',
  'choice.duplicate': 'surplus',
  'choice.invalid': 'ignored',
  'choice.already-proficient': 'once',
  'spell.already-known': 'once',
  'feat.prerequisite-level': 'counts',
  'feat.prerequisite-score': 'counts',
  'feat.prerequisite-feature': 'counts',
  'class-option.prerequisite': 'counts',
};

/** Points no sheet can do without, and rules of the campaign every sheet is aligned with (conform.ts) */
const NEVER_KEPT: ReadonlySet<string> = new Set(['content.homebrew-not-allowed', 'multiclass.not-allowed', 'abilities.method-not-allowed', 'content.unknown', 'level.out-of-range', 'level.not-supported', 'multiclass.level-invalid', 'multiclass.levels-exceed']);

const isAbility = (value: unknown): value is Ability => ABILITIES.some((ability) => ability === value);

function titleOf(issue: Issue, t: PointTexts): string {
  const { code } = issue;
  const path = issue.path ?? '';
  if (path === 'backgroundBonus') return t.titles.increases;
  if (code.startsWith('abilities.')) return t.titles.abilities;
  if (code.startsWith('hit-points.')) return t.titles.hitPoints;
  if (code.startsWith('level.')) return t.titles.level;
  if (path.startsWith('multiclass')) return t.titles.multiclass;
  if (path.startsWith('purchases')) return t.titles.purchases;
  if (code === 'content.homebrew-not-allowed') return t.titles.other;
  if (path === 'class') return t.titles.class;
  if (path === 'background') return t.titles.background;
  if (path === 'species') return t.titles.species;
  return t.titles.other;
}

/** Describes one point; `issues` is the whole check, whose issues of the same place and code are one point */
export function describeProblem(issue: Issue, issues: readonly Issue[], resolved: ResolvedBuild, labels: RulesLabels, dictionary: TranslationDictionary, lang: string, voice?: ProblemVoice): ProblemText {
  const t = dictionary.takeover.points;
  const { build } = resolved;
  const together = issues.filter((other) => other.code === issue.code && other.path === issue.path);
  const list = (names: readonly string[], type: 'conjunction' | 'disjunction' = 'conjunction') => new Intl.ListFormat(lang, { type }).format([...new Set(names)]);
  const slot = slotOfPath(resolved.slots, issue.path ?? '');
  const increase = (ability: Ability) => formatMessage(dictionary.characters.increases.byPoints, { ability: labels.ability(ability), points: build.backgroundBonus[ability] ?? 0 });

  const params: Record<string, string | number> = { ...issue.params, level: build.level };
  if (issue.code === 'feat.prerequisite-level') params.required = issue.params?.level ?? '';
  if (slot) {
    const picks = build.choices[slot.id] ?? [];
    params.count = slot.count;
    params.picked = picks.length;
    const values = together.flatMap(({ params: own }) => (typeof own?.value === 'string' ? [own.value] : []));
    // A pick taken too often comes without its value
    const named = values.length > 0 ? values : picks.filter((pick, index) => picks.indexOf(pick) !== index);
    params.names = list(named.map((value) => labels.pick(slot, value, resolved)));
  }
  const ref = issue.params?.ref;
  if (typeof ref === 'string') {
    const kind = issue.code.startsWith('feat.') ? 'feat' : issue.code.startsWith('multiclass.') || issue.path?.startsWith('multiclass') ? 'class' : issue.path?.startsWith('purchases') ? 'item' : null;
    const field = issue.path === 'class' || issue.path === 'background' || issue.path === 'species' ? issue.path : null;
    params.name = slot && !kind ? labels.pick(slot, ref, resolved) : labels.entry(kind ?? field ?? 'item', ref);
  }
  let several = false;
  if (voice?.kind === 'dm') params.character = voice.name;
  if (resolved.background) {
    const allowed = resolved.background.data.abilityScores;
    const raised = ABILITIES.filter((ability) => build.backgroundBonus[ability]);
    params.background = labels.text(resolved.background.name);
    params.allowed = list(allowed.map(labels.ability), 'disjunction');
    const given = issue.code === 'background-bonus.ability-not-allowed' ? raised.filter((ability) => !allowed.includes(ability)) : raised;
    several = given.length > 1;
    params.given = list(given.map(increase));
  }
  if (issue.code === 'abilities.above-maximum') {
    const scores = finalAbilityScores(build);
    params.abilities = list(together.flatMap(({ params: own }) => (isAbility(own?.ability) ? [formatMessage(t.score, { ability: labels.ability(own.ability), value: scores[own.ability] })] : [])));
  }
  if (issue.code === 'abilities.method-not-allowed' && build.abilities) params.method = dictionary.characterWizard.abilitiesStep.methods[build.abilities.method];
  if (issue.code === 'class-option.prerequisite') {
    const active = resolved.classOptions.find(({ option, via }) => via === issue.path && option.key === issue.params?.option);
    const required = active?.list.options.find((option) => option.key === issue.params?.required);
    params.option = labels.text(active?.option.name);
    params.required = labels.text(required?.name);
  }
  if (issue.code === 'purchase.insufficient-coins') {
    for (const key of ['spent', 'budget'] as const) params[key] = labels.gp(Number(issue.params?.[key] ?? 0));
  }

  const spoken: Readonly<Record<string, string>> = voice ? (voice.kind === 'own' ? t.own : t.named) : {};
  const texts: Readonly<Record<string, string>> = { ...t.texts, ...spoken };
  const headlines: Readonly<Record<string, string>> = t.headlines;
  const open = issue.severity === 'incomplete';
  const meaning = open ? 'open' : MEANINGS[issue.code];
  const title = slot ? labels.slotTitle(slot) : titleOf(issue, t);
  return {
    title,
    headline: formatMessage(headlines[issue.code] ?? (open ? t.headlines.open : t.headlines.error), { title }),
    text: formatMessage((several ? texts[`${issue.code}.several`] : undefined) ?? texts[issue.code] ?? t.texts.fallback, params),
    meaning: meaning ? t.meaning[meaning] : null,
    ask: issue.path === 'backgroundBonus' && resolved.background ? formatMessage(t.ask.increases, params) : open ? t.ask.open : t.ask.change,
    keepable: issue.severity === 'error' && !NEVER_KEPT.has(issue.code),
  };
}
